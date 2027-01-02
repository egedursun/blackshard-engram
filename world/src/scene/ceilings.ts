import * as THREE from "three";
import { house, type Box } from "../house";
import { PARTITIONS } from "../items/catalog";
import { WINDOW_HEAD, WINDOW_SILL } from "../layout";
import { COLORS as STRUCTURE_COLORS, COURT, FIRST_PERSON_DOOR_HEAD, CUT_WALL_HEIGHT, FULL_WALL_HEIGHT, GREENHOUSE_ROOM, INNER, TERRACE, WALL_T, corridorRects, courtRects, doorInfos, minusBoxes, onTerraceGlass, terraceRect, uniqueWalls } from "./building";
import { mergeSafe } from "./geometry";
import { ROOM_ACCENT } from "./theme";
import { VIEWS, viewPlans } from "./views";

// First person (human-scratchpad/DUNYAYA-GIRIS.md, "Tavan"): every room gets a real ceiling with its skylights and
// lights, and the walls the top-down view cuts to 0.35 m stand at their full 3 m. Built once, lazily, the first time
// first person starts (scene/first-person-view.ts); the top-down and orbit views never draw any of it.
//
// Everything is merged into a handful of meshes: one opaque mesh coloured per vertex (ceiling skins, beams, panels,
// raised walls, lintels), one unlit mesh for the light panels and one glass mesh (skylights, windows, glass
// partitions). No piece casts a shadow: a ceiling casting the key light's shadow would put every room in the dark.

export const CEILING = {
  // The skin every room's ceiling shows, hung just under the structural slab over the whole house.
  skin: 0.02,
  slab: 0.12,
  // Decoration hangs this far under the surface it is fixed to, so no face of it lies on that surface.
  hang: 0.003,
  // Raised walls and lintels stop this far under the slab.
  below: 0.002,
  doorHead: FIRST_PERSON_DOOR_HEAD,
  fill: 0.5,
  beam: { w: 0.16, h: 0.2, pitch: 1.4, plate: 0.12 },
  pendant: { drop: 0.55, shade: 0.34, lamp: 0.26, cord: 0.012 },
  panel: { cell: 1.2, seam: 0.02, light: 0.62, inset: 0.18, strip: 0.04 },
  baffle: { w: 0.06, h: 0.28, pitch: 0.6, inset: 0.3, spot: 0.12, spots: 1.8 },
  pergola: { main: 0.16, mainW: 0.12, slat: 0.08, slatW: 0.05, slatPitch: 0.45, bay: 1.9 },
  glass: { opacity: 0.16 },
};

export type CeilingStyle = "wood" | "panel" | "acoustic" | "pergola" | "open";

// How each room's ceiling is dressed: wood beams for the warm living rooms, clean panels for the working rooms, dark
// acoustic baffles where there is sound or a screen, a pergola under the terrace's glass dome. The greenhouse's own
// glazed roof (greenhouse.ts) is its ceiling. A room not listed gets panels.
export const CEILING_STYLES: Record<string, CeilingStyle> = {
  salon: "wood",
  bar: "wood",
  kutuphane: "wood",
  yatak: "wood",
  muzik: "wood",
  hobi: "wood",
  spa: "wood",
  mutfak: "wood",
  teras: "pergola",
  sera: "open",
  sinema: "acoustic",
  karaoke: "acoustic",
  oyun: "acoustic",
  dans: "acoustic",
};

export const CEILING_TONES: Record<CeilingStyle | "corridor", { skin: string; part: string; deep: string; lamp: string }> = {
  wood: { skin: "#efe5d8", part: "#a8794c", deep: "#7e5a3a", lamp: "#ffe2ad" },
  panel: { skin: "#eef1f5", part: "#c5ccd6", deep: "#9aa4b3", lamp: "#f4fbff" },
  acoustic: { skin: "#262b38", part: "#363c4e", deep: "#1a1e29", lamp: "#fff1d6" },
  pergola: { skin: "#efe5d8", part: "#b98a58", deep: "#8f6440", lamp: "#ffe2ad" },
  open: { skin: "#efe5d8", part: "#b98a58", deep: "#8f6440", lamp: "#ffe2ad" },
  corridor: { skin: "#e4e8ee", part: "#c5ccd6", deep: "#9aa4b3", lamp: "#d8f6ff" },
};

const unit = new THREE.BoxGeometry(1, 1, 1);
const colour = new THREE.Color();

// Boxes by kind, each coloured per vertex, merged into one mesh per kind at the end.
export class Collector {
  readonly parts: Record<"solid" | "lamp" | "glass", THREE.BufferGeometry[]> = { solid: [], lamp: [], glass: [] };

  // A box over plan rectangle b (x0, z0, x1, z1) from y0 to y1.
  box(kind: keyof Collector["parts"], b: Box, y0: number, y1: number, hex: string): void {
    const w = b[2] - b[0];
    const d = b[3] - b[1];
    const h = y1 - y0;
    if (w <= 1e-4 || d <= 1e-4 || h <= 1e-4) return;
    const g = unit.clone().scale(w, h, d).translate((b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
    this.paint(g, hex);
    this.parts[kind].push(g);
  }

  // A beam of square section w from a to b (3D points, y up).
  beam(kind: keyof Collector["parts"], a: THREE.Vector3, b: THREE.Vector3, w: number, hex: string): void {
    const len = a.distanceTo(b);
    if (len < 1e-4) return;
    const g = unit.clone().scale(w, w, len);
    const m = new THREE.Matrix4().lookAt(b, a, Math.abs(b.y - a.y) > len * 0.999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
    m.setPosition(a.clone().add(b).multiplyScalar(0.5));
    g.applyMatrix4(m);
    this.paint(g, hex);
    this.parts[kind].push(g);
  }

  // A flat triangle fan of glass through the given points (a convex polygon).
  polygon(kind: keyof Collector["parts"], pts: THREE.Vector3[], hex: string): void {
    const pos: number[] = [];
    for (let i = 1; i + 1 < pts.length; i++) for (const p of [pts[0], pts[i], pts[i + 1]]) pos.push(p.x, p.y, p.z);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    g.setAttribute("uv", new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
    this.paint(g, hex);
    this.parts[kind].push(g);
  }

  private paint(g: THREE.BufferGeometry, hex: string): void {
    colour.set(hex);
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([colour.r, colour.g, colour.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  }

  meshes(name: string, mats: CeilingMaterials): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const kind of ["solid", "lamp", "glass"] as const) {
      const list = this.parts[kind];
      if (!list.length) continue;
      const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
      const mesh = new THREE.Mesh(mergeSafe(flat), mats[kind]);
      mesh.name = `${name}.${kind}`;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.matrixAutoUpdate = false;
      if (kind === "glass") mesh.renderOrder = 3;
      out.push(mesh);
      for (const g of list) g.dispose();
    }
    return out;
  }
}

export type CeilingMaterials = Record<"solid" | "lamp" | "glass", THREE.Material>;

// The opaque material lights itself a little in its own vertex colour, as the house's side walls do (SIDE_WALL_FILL),
// so a ceiling the sun never reaches still reads.
export function ceilingMaterials(): CeilingMaterials {
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, emissive: new THREE.Color(CEILING.fill, CEILING.fill, CEILING.fill) });
  solid.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("vec3 totalEmissiveRadiance = emissive;", "vec3 totalEmissiveRadiance = emissive * vColor.rgb;");
  };
  solid.customProgramCacheKey = () => "ceiling-fill";
  const lamp = new THREE.MeshBasicMaterial({ vertexColors: true });
  const glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0, transparent: true, opacity: CEILING.glass.opacity, depthWrite: false, side: THREE.DoubleSide });
  return { solid, lamp, glass };
}

// Plan boxes of b left once the holes are cut out of it.
function clip(b: Box, holes: Box[]): Box[] {
  return holes.length ? minusBoxes(b, holes) : [b];
}

function overlapsAny(b: Box, holes: Box[]): boolean {
  return holes.some((h) => h[0] < b[2] && h[2] > b[0] && h[1] < b[3] && h[3] > b[1]);
}

// Dresses the underside of a ceiling over plan box b whose visible surface is at height ceil.
export function dress(c: Collector, b: Box, ceil: number, style: CeilingStyle, accent: string, holes: Box[] = []): void {
  const T = CEILING_TONES[style];
  const top = ceil - CEILING.hang;
  const [x0, z0, x1, z1] = b;
  const w = x1 - x0;
  const d = z1 - z0;
  const wide = w >= d;
  // u runs along the long side, v across it.
  const rect = (u0: number, u1: number, v0: number, v1: number): Box => (wide ? [x0 + u0, z0 + v0, x0 + u1, z0 + v1] : [x0 + v0, z0 + u0, x0 + v1, z0 + u1]);
  const L = wide ? w : d;
  const S = wide ? d : w;
  const put = (kind: "solid" | "lamp", r: Box, y0: number, y1: number, hex: string) => {
    for (const p of clip(r, holes)) c.box(kind, p, y0, y1, hex);
  };
  const lamp = (r: Box, y0: number, y1: number, hex = T.lamp) => {
    if (!overlapsAny(r, holes)) c.box("lamp", r, y0, y1, hex);
  };
  if (style === "wood") {
    const B = CEILING.beam;
    const P = CEILING.pendant;
    // Wall plates along both long sides, beams across the short span on an even pitch, a pendant in every other bay.
    put("solid", rect(0.003, L - 0.003, 0.003, 0.003 + B.plate), top - B.plate, top, T.deep);
    put("solid", rect(0.003, L - 0.003, S - 0.003 - B.plate, S - 0.003), top - B.plate, top, T.deep);
    const n = Math.max(2, Math.round(L / B.pitch));
    for (let i = 1; i < n; i++) {
      const u = (L * i) / n;
      put("solid", rect(u - B.w / 2, u + B.w / 2, 0.003 + B.plate + 0.002, S - 0.003 - B.plate - 0.002), top - B.h, top, T.part);
    }
    const rows = S > 8 ? [S / 3, (2 * S) / 3] : [S / 2];
    for (let i = 0; i < n; i += 2) {
      const u = (L * (i + 0.5)) / n;
      for (const v of rows) {
        const y = top - P.drop;
        put("solid", rect(u - P.cord / 2, u + P.cord / 2, v - P.cord / 2, v + P.cord / 2), y, top, T.deep);
        put("solid", rect(u - P.shade / 2, u + P.shade / 2, v - P.shade / 2, v + P.shade / 2), y - 0.12, y, T.deep);
        lamp(rect(u - P.lamp / 2, u + P.lamp / 2, v - P.lamp / 2, v + P.lamp / 2), y - 0.16, y - 0.12 - 0.002);
      }
    }
    return;
  }
  if (style === "panel") {
    const P = CEILING.panel;
    // A seam grid on an even cell, a light panel in every other cell, a thin accent strip round the edge.
    const nu = Math.max(1, Math.round(L / P.cell));
    const nv = Math.max(1, Math.round(S / P.cell));
    for (let i = 1; i < nu; i++) {
      const u = (L * i) / nu;
      put("solid", rect(u - P.seam / 2, u + P.seam / 2, 0.003, S - 0.003), top - 0.005, top, T.part);
    }
    for (let j = 1; j < nv; j++) {
      const v = (S * j) / nv;
      // Cross seams stop short of the long seams, so the two never share a face.
      for (let i = 0; i < nu; i++) put("solid", rect((L * i) / nu + P.seam / 2 + 0.002, (L * (i + 1)) / nu - P.seam / 2 - 0.002, v - P.seam / 2, v + P.seam / 2), top - 0.005, top, T.part);
    }
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        if ((i + j) % 2) continue;
        const u = (L * (i + 0.5)) / nu;
        const v = (S * (j + 0.5)) / nv;
        const h = Math.min(P.light, L / nu - 0.2, S / nv - 0.2) / 2;
        if (h > 0.1) lamp(rect(u - h, u + h, v - h, v + h), top - 0.006, top - 0.001);
      }
    strip(c, b, P.inset, P.strip, top - 0.004, top - 0.001, accent, holes);
    return;
  }
  if (style === "acoustic") {
    const A = CEILING.baffle;
    // Dark baffles along the long side, small warm downlights between them, the accent strip round the edge.
    const n = Math.max(2, Math.floor((S - 2 * A.inset) / A.pitch));
    for (let j = 0; j <= n; j++) {
      const v = A.inset + ((S - 2 * A.inset) * j) / n;
      put("solid", rect(A.inset, L - A.inset, v - A.w / 2, v + A.w / 2), top - A.h, top, T.part);
    }
    const nu = Math.max(1, Math.round(L / A.spots));
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < n; j += 2) {
        const u = (L * (i + 0.5)) / nu;
        const v = A.inset + ((S - 2 * A.inset) * (j + 0.5)) / n;
        lamp(rect(u - A.spot / 2, u + A.spot / 2, v - A.spot / 2, v + A.spot / 2), top - 0.006, top - 0.001);
      }
    strip(c, b, 0.12, 0.03, top - 0.004, top - 0.001, accent, holes);
    return;
  }
  if (style === "pergola") {
    const G = CEILING.pergola;
    // Main beams across the short span on the terrace's bay, slats along the long side resting on them, a warm bulb
    // under every other beam crossing.
    const mainTop = ceil - G.slat - 0.003;
    const n = Math.max(2, Math.round(L / G.bay));
    for (let i = 0; i <= n; i++) {
      const u = Math.min(L - G.mainW / 2 - 0.01, Math.max(G.mainW / 2 + 0.01, (L * i) / n));
      put("solid", rect(u - G.mainW / 2, u + G.mainW / 2, 0.01, S - 0.01), mainTop - G.main, mainTop, T.deep);
    }
    const m = Math.max(2, Math.round(S / G.slatPitch));
    for (let j = 0; j <= m; j++) {
      const v = Math.min(S - G.slatW / 2 - 0.02, Math.max(G.slatW / 2 + 0.02, (S * j) / m));
      put("solid", rect(0.02, L - 0.02, v - G.slatW / 2, v + G.slatW / 2), mainTop + 0.003, ceil - 0.003, T.part);
    }
    for (let i = 1; i < n; i += 2) {
      const u = (L * i) / n;
      for (const v of [S / 3, (2 * S) / 3]) lamp(rect(u - 0.06, u + 0.06, v - 0.06, v + 0.06), mainTop - G.main - 0.12, mainTop - G.main - 0.002);
    }
  }
}

// A thin lit strip round the inside of b, inset from its edges. The four runs stop short of each other's ends.
function strip(c: Collector, b: Box, inset: number, width: number, y0: number, y1: number, hex: string, holes: Box[]): void {
  const [x0, z0, x1, z1] = [b[0] + inset, b[1] + inset, b[2] - inset, b[3] - inset];
  if (x1 - x0 < 1 || z1 - z0 < 1) return;
  const runs: Box[] = [
    [x0, z0, x1, z0 + width],
    [x0, z1 - width, x1, z1],
    [x0, z0 + width + 0.002, x0 + width, z1 - width - 0.002],
    [x1 - width, z0 + width + 0.002, x1, z1 - width - 0.002],
  ];
  for (const r of runs) for (const p of clip(r, holes)) c.box("lamp", p, y0, y1, hex);
}

function horizontal(b: Box): boolean {
  return b[2] - b[0] >= b[3] - b[1];
}

function roomRect(id: string): Box {
  const r = house.rooms[id];
  return [r.x, r.y, r.x + r.w, r.y + r.h];
}

// Rooms with their own roof (the terrace's glass dome, the greenhouse): no slab over them, no raised wall round them.
function roofed(): Box[] {
  const out: Box[] = [];
  const t = terraceRect();
  if (t) out.push([t[0] - WALL_T / 2, t[1] - WALL_T / 2, t[2] + WALL_T / 2, t[3] + WALL_T / 2]);
  if (house.rooms[GREENHOUSE_ROOM]) {
    const g = roomRect(GREENHOUSE_ROOM);
    out.push([g[0] - WALL_T, g[1] - WALL_T, g[2] + WALL_T, g[3] + WALL_T]);
  }
  return out;
}

function inside(b: Box, outer: Box, eps = 0.01): boolean {
  return b[0] >= outer[0] - eps && b[1] >= outer[1] - eps && b[2] <= outer[2] + eps && b[3] <= outer[3] + eps;
}

// The walls that stand 0.35 m in the top-down view, raised to full height: solid where the wall is solid, a sill, a
// pane and a head where the wall has a window, only above the view frames (views.ts) where a wall has one.
export function raisedWalls(c: Collector): void {
  const top = FULL_WALL_HEIGHT - CEILING.below;
  const base = CUT_WALL_HEIGHT - CEILING.below;
  const wall = STRUCTURE_COLORS.wall;
  const own = roofed();
  const fulls = uniqueWalls().filter((w) => w.height === "full").map((w) => w.box);
  const plans = viewPlans();
  const solid = (b: Box, y0: number, y1: number) => {
    const into = fulls.filter((f) => f[0] < b[2] && f[2] > b[0] && f[1] < b[3] && f[3] > b[1]);
    for (const p of clip(b, into)) c.box("solid", p, y0, y1, wall);
  };
  for (const w of uniqueWalls()) {
    if (w.height !== "cut") continue;
    if (own.some((o) => inside(w.box, o)) || onTerraceGlass(w.box)) continue;
    const along = horizontal(w.box);
    const a0 = along ? w.box[0] : w.box[1];
    const a1 = along ? w.box[2] : w.box[3];
    const span = (s: number, e: number, grow = 0): Box => (along ? [s, w.box[1] - grow, e, w.box[3] + grow] : [w.box[0] - grow, s, w.box[2] + grow, e]);
    // Breaks along the wall: its windows (outer walls) and view frames (inner walls).
    type Brk = { a: number; b: number; kind: "window" | "view"; top?: number };
    const breaks: Brk[] = [];
    for (const o of house.windows) if (w.outer === o.side && o.b > a0 && o.a < a1) breaks.push({ a: Math.max(o.a, a0), b: Math.min(o.b, a1), kind: "window" });
    for (const p of plans) {
      if (p.along !== along) continue;
      const across = along ? [w.box[1], w.box[3]] : [w.box[0], w.box[2]];
      if (Math.abs(across[0] - p.back) > 0.03 || Math.abs(across[1] - p.face) > 0.03) continue;
      if (p.b > a0 && p.a < a1) breaks.push({ a: Math.max(p.a, a0), b: Math.min(p.b, a1), kind: "view", top: p.top + VIEWS.line + 0.002 });
    }
    breaks.sort((p, q) => p.a - q.a);
    let cursor = a0;
    for (const k of breaks) {
      if (k.a > cursor) solid(span(cursor, k.a), base, top);
      if (k.kind === "view") solid(span(k.a, k.b), k.top ?? top, top);
      else {
        // The sill encloses the low window strip the top-down view draws (0 to 0.35 m), so it is hidden, not doubled.
        c.box("solid", span(k.a, k.b, 0.003), 0, WINDOW_SILL, wall);
        c.box("glass", span(k.a + 0.01, k.b - 0.01, -(WALL_T / 2 - 0.008)), WINDOW_SILL, WINDOW_HEAD, STRUCTURE_COLORS.glass);
        solid(span(k.a, k.b), WINDOW_HEAD, top);
      }
      cursor = Math.max(cursor, k.b);
    }
    if (a1 > cursor) solid(span(cursor, a1), base, top);
  }
  // The rooms' own partitions (the sound booth, the edit wall, the glass screen) run up to the ceiling too.
  for (const o of house.obstacles) {
    const kind = PARTITIONS[o.name];
    if (!kind) continue;
    if (kind === "wall") solid(o.box, base, top);
    else {
      const along = horizontal(o.box);
      const pane: Box = along ? [o.box[0] + 0.05, o.box[1], o.box[2] - 0.05, o.box[3]] : [o.box[0], o.box[1] + 0.05, o.box[2], o.box[3] - 0.05];
      c.box("glass", pane, CUT_WALL_HEIGHT + 0.014, top - 0.06, STRUCTURE_COLORS.glass);
      c.box("solid", o.box, top - 0.06, top, wall);
    }
  }
  // Lintels over every door in a raised wall.
  for (const d of doorInfos()) {
    if (d.room === GREENHOUSE_ROOM) continue;
    const b: Box = d.horizontal ? [d.a, d.line - WALL_T / 2, d.b, d.line + WALL_T / 2] : [d.line - WALL_T / 2, d.a, d.line + WALL_T / 2, d.b];
    if (own.some((o) => inside(b, o))) continue;
    if (fulls.some((f) => f[0] < b[2] && f[2] > b[0] && f[1] < b[3] && f[3] > b[1])) continue;
    solid(b, CEILING.doorHead, top);
  }
  // Round the terrace and the greenhouse, whose glass stops at 2.6 m: a band on the wall's outer half closes the gap up
  // to the neighbours' ceiling, clear of their own glass and roof.
  for (const o of own) {
    const eave = TERRACE.head;
    const h = WALL_T / 2 - 0.01;
    for (const b of [
      [o[0] - 0.001, o[1] - 0.001, o[2] + 0.001, o[1] + h],
      [o[0] - 0.001, o[3] - h, o[2] + 0.001, o[3] + 0.001],
      [o[0] - 0.001, o[1] + h + 0.002, o[0] + h, o[3] - h - 0.002],
      [o[2] - h, o[1] + h + 0.002, o[2] + 0.001, o[3] - h - 0.002],
    ] as Box[])
      if (inside(b, INNER, 0.2)) c.box("solid", b, eave + 0.004, top, wall);
  }
}

// The house's ceilings: the structural slab over every room and corridor (cut round the courtyard, the terrace, the
// greenhouse and the skylights), each room's dressed skin under it, glass over the skylights.
export function houseCeilings(c: Collector): void {
  const own = roofed();
  const skylights = house.skylights.filter((s) => s.room !== GREENHOUSE_ROOM).map((s) => s.box);
  const holes = [...courtRects(), ...own, ...skylights];
  const y0 = FULL_WALL_HEIGHT;
  for (const p of clip(INNER, holes)) c.box("solid", p, y0, y0 + CEILING.slab, CEILING_TONES.corridor.skin);
  for (const id of Object.keys(house.rooms)) {
    if (id === COURT) continue;
    const style = CEILING_STYLES[id] ?? "panel";
    const accent = ROOM_ACCENT[id] ?? ROOM_ACCENT.koridor;
    const r = roomRect(id);
    if (style === "open") continue;
    if (style === "pergola") {
      dress(c, r, TERRACE.head, style, accent);
      continue;
    }
    const mine = skylights.filter((s) => overlapsAny(s, [r]));
    for (const p of clip(r, mine)) c.box("solid", p, y0 - CEILING.skin, y0, CEILING_TONES[style].skin);
    dress(c, r, y0 - CEILING.skin, style, accent, mine);
  }
  // Skylights: a pane at the top of the slab's opening, split by mullions, a frame round the well.
  for (const s of house.skylights) {
    if (s.room === GREENHOUSE_ROOM) continue;
    const [x0, z0, x1, z1] = s.box;
    const top = y0 + CEILING.slab;
    c.box("glass", [x0 + 0.004, z0 + 0.004, x1 - 0.004, z1 - 0.004], top - 0.02, top - 0.01, STRUCTURE_COLORS.glass);
    const nx = Math.max(1, Math.round((x1 - x0) / VIEWS.skylight.pane));
    const nz = Math.max(1, Math.round((z1 - z0) / VIEWS.skylight.pane));
    const m = VIEWS.skylight.mullion / 2;
    for (let i = 1; i < nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      c.box("solid", [x - m, z0 + 0.004, x + m, z1 - 0.004], top - 0.05, top - 0.022, STRUCTURE_COLORS.frame);
    }
    for (let j = 1; j < nz; j++) {
      const z = z0 + ((z1 - z0) * j) / nz;
      c.box("solid", [x0 + 0.004, z - m, x1 - 0.004, z + m], top - 0.06, top - 0.052, STRUCTURE_COLORS.frame);
    }
  }
  // Corridors: a lit line down the middle of every run.
  for (const b of corridorRects()) {
    if (overlapsAny(b, own)) continue;
    const wide = b[2] - b[0] >= b[3] - b[1];
    const mid = wide ? (b[1] + b[3]) / 2 : (b[0] + b[2]) / 2;
    const run: Box = wide ? [b[0] + 0.4, mid - 0.04, b[2] - 0.4, mid + 0.04] : [mid - 0.04, b[1] + 0.4, mid + 0.04, b[3] - 0.4];
    if (run[2] - run[0] > 0.2 && run[3] - run[1] > 0.02) c.box("lamp", run, y0 - 0.006, y0 - 0.001, CEILING_TONES.corridor.lamp);
  }
}

// The house's first-person layer: ceilings and raised walls, a few merged meshes.
export function buildHouseCeilings(): THREE.Group {
  const group = new THREE.Group();
  group.name = "ceilings.house";
  const c = new Collector();
  houseCeilings(c);
  raisedWalls(c);
  for (const m of c.meshes("ceilings.house", ceilingMaterials())) group.add(m);
  return group;
}
