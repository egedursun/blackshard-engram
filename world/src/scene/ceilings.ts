import * as THREE from "three";
import { house, type Box } from "../house";
import { PARTITIONS } from "../items/catalog";
import drones from "../protocol/drones.json";
import { WINDOW_HEAD, WINDOW_SILL } from "../layout";
import { COLORS as STRUCTURE_COLORS, COURT, DOOR_LEAF_T, FIRST_PERSON_DOOR_HEAD, CUT_WALL_HEIGHT, FULL_WALL_HEIGHT, GLASS_DOORS, GREENHOUSE_ROOM, INNER, TERRACE, WALL_T, corridorRects, courtRects, doorInfos, minusBoxes, onTerraceGlass, terraceRect, uniqueWalls, type DoorDress, type DoorLeaf } from "./building";
import { mergeSafe } from "./geometry";
import { FLOORS, ROOM_ACCENT, STANDOFF } from "./theme";
import { VIEWS, viewBox, viewPlans } from "./views";
import { corridorWalls } from "./corridor-walls";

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
  // A raised piece that hides a piece of the top-down view (a window's low strip and its cap) stands this far past it:
  // far enough that the depth buffer never lets the hidden face through from across the house.
  enclose: STANDOFF,
  // A pane's edge stands this far inside the opaque frame or cap that holds it, so its end faces lie inside that.
  bury: 0.01,
  doorHead: FIRST_PERSON_DOOR_HEAD,
  fill: 0.5,
  // The cornice's deep run on the ceiling (depth from the wall, height) and the shallower step under it.
  cornice: { depth: 0.11, h: 0.05, step: 0.05, stepH: 0.07 },
  beam: { w: 0.16, h: 0.16, fillet: 0.1, filletH: 0.05, pitch: 1.3 },
  // A pendant: canopy, cord, cap and drum shade, its lamp under the drum; sized from what it hangs over, a row of them
  // spaced along a long table.
  pendant: { canopy: 0.1, canopyH: 0.03, cord: 0.012, cap: 0.05, drum: 0.14, min: 0.26, max: 0.5, spacing: 1.2, low: 1.95, soft: 2.1 },
  linear: { w: 0.12, h: 0.06, lit: 0.07, min: 0.8, max: 2.4 },
  panel: { cell: 1.2, reveal: 0.025, tile: 0.018, bezel: 0.07, recess: 0.01, band: 0.1, strip: 0.04 },
  // The baffles' depths stop short of the drones' highest lane (DRONE_CLEAR): a drone flies under them in every room.
  baffle: { w: 0.05, depths: [0.18, 0.26, 0.22], pitch: 0.5, inset: 0.6, carrier: 0.05, carrierH: 0.03, carrierAt: 0.35, can: 0.16, canH: 0.014, lamp: 0.1, spots: 1.8 },
  well: { trim: 0.06, trimH: 0.025, liner: 0.025, up: 0.35 },
  // `dock`: the coffer stops this far round each drone dock's plate, so the dock hangs from the slab in a clean recess.
  coffer: { channel: 0.4, drop: 0.07, lamp: 0.08, soffit: "#eef1f5", dock: 0.06 },
  pergola: { main: 0.16, mainW: 0.12, slat: 0.08, slatW: 0.05, slatPitch: 0.45, bay: 1.9 },
  glass: { opacity: 0.16 },
};

// The lowest a ceiling piece may hang where a drone can fly (the server's flight planner, body/drones.rs, through
// protocol/drones.json): above the top of a drone on its highest lane, tilted as far as it tilts, by the head margin it
// keeps under a door head. Pendants and linear lights hang lower only over the furniture they light, which the drones
// keep clear of.
export const DRONE_CLEAR = Math.max(...drones.lanes) + drones.half_h + drones.radius * Math.sin(drones.tilt_max) + drones.head_margin;

// Where the drones' docks hang from the corridor ceilings, each its plate grown by the coffer's reveal.
export function dockRecesses(): Box[] {
  const half = drones.dock_plate / 2 + CEILING.coffer.dock;
  return (drones.docks as number[][]).map(([x, z]) => [x - half, z - half, x + half, z + half]);
}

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
  panel: { skin: "#a9b2bf", part: "#f2f4f7", deep: "#9aa4b3", lamp: "#f4fbff" },
  acoustic: { skin: "#262b38", part: "#363c4e", deep: "#1a1e29", lamp: "#fff1d6" },
  pergola: { skin: "#efe5d8", part: "#b98a58", deep: "#8f6440", lamp: "#ffe2ad" },
  open: { skin: "#efe5d8", part: "#b98a58", deep: "#8f6440", lamp: "#ffe2ad" },
  corridor: { skin: "#e4e8ee", part: "#c5ccd6", deep: "#9aa4b3", lamp: "#d8f6ff" },
};

const unit = new THREE.BoxGeometry(1, 1, 1);
const colour = new THREE.Color();

// Boxes by kind, each coloured per vertex, merged into one mesh per kind at the end.
export class Collector {
  // "dome": the station's vault panes, drawn with their own glass (station/dome-glass.ts).
  readonly parts: Record<"solid" | "lamp" | "glass" | "dome", THREE.BufferGeometry[]> = { solid: [], lamp: [], glass: [], dome: [] };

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

  // A box of size w × h × d placed by matrix m (its centre and axes).
  oriented(kind: keyof Collector["parts"], m: THREE.Matrix4, w: number, h: number, d: number, hex: string): void {
    if (w <= 1e-4 || h <= 1e-4 || d <= 1e-4) return;
    const g = unit.clone().scale(w, h, d).applyMatrix4(m);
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
    for (const kind of ["solid", "lamp", "glass", "dome"] as const) {
      const list = this.parts[kind];
      const mat = mats[kind];
      if (!list.length || !mat) continue;
      const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
      const mesh = new THREE.Mesh(mergeSafe(flat), mat);
      mesh.name = `${name}.${kind}`;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.matrixAutoUpdate = false;
      if (kind === "glass" || kind === "dome") mesh.renderOrder = 3;
      out.push(mesh);
      for (const g of list) g.dispose();
    }
    return out;
  }
}

export type CeilingMaterials = Record<"solid" | "lamp" | "glass", THREE.Material> & { dome?: THREE.Material };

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

// A table, a bed or a sofa group a room hangs its lights over (houseCeilings): its plan box and how low the light comes.
export type Anchor = { box: Box; low: number };

// Dresses the underside of a ceiling over plan box b whose visible surface is at height ceil: a stepped cornice where
// ceiling meets wall, then the field inside it in the room's style, and lights over the room's anchors (its tables, bed
// and sofas) or, with none, on the field's own rhythm. `tone` tints the ceiling toward the room's palette.
//
// Every piece hangs from the surface above it: the field's pieces 3 mm under the skin, a light's canopy under whatever
// is over it (a beam, a baffle, a tile), so no two pieces share a face.
export function dress(c: Collector, b: Box, ceil: number, style: CeilingStyle, accent: string, holes: Box[] = [], anchors: Anchor[] = [], tone?: string): void {
  const T = toned(style, tone);
  const top = ceil - CEILING.hang;
  const [x0, z0, x1, z1] = b;
  const w = x1 - x0;
  const d = z1 - z0;
  const wide = w >= d;
  // u runs along the long side, v across it.
  const rect = (u0: number, u1: number, v0: number, v1: number): Box => (wide ? [x0 + u0, z0 + v0, x0 + u1, z0 + v1] : [x0 + v0, z0 + u0, x0 + v1, z0 + u1]);
  const L = wide ? w : d;
  const S = wide ? d : w;
  // The pieces a light may hang from, with their undersides.
  const hung: { r: Box; y: number }[] = [];
  const put = (kind: "solid" | "lamp", r: Box, y0: number, y1: number, hex: string) => {
    for (const p of clip(r, holes)) {
      c.box(kind, p, y0, y1, hex);
      if (kind === "solid") hung.push({ r: p, y: y0 });
    }
  };
  const lamp = (r: Box, y0: number, y1: number, hex = T.lamp) => {
    if (!overlapsAny(r, holes)) c.box("lamp", r, y0, y1, hex);
  };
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
    return;
  }
  // The cornice: a deep run on the ceiling along every wall and a shallower one under it against the wall, so the
  // profile steps back as it comes down. The long sides' runs go corner to corner, the short sides' stop against them.
  const K = CEILING.cornice;
  const ring = (depth: number, y0: number, y1: number) => {
    put("solid", rect(0, L, 0, depth), y0, y1, T.trim);
    put("solid", rect(0, L, S - depth, S), y0, y1, T.trim);
    put("solid", rect(0, depth, depth, S - depth), y0, y1, T.trim);
    put("solid", rect(L - depth, L, depth, S - depth), y0, y1, T.trim);
  };
  ring(K.depth, top - K.h, top);
  ring(K.step, top - K.h - K.stepH, top - K.h);
  const edge = K.depth;
  if (style === "wood") {
    const B = CEILING.beam;
    // Beams across the short span on an even pitch, each a deep body with a narrower fillet under it, ending against
    // the cornice's upper run.
    const n = Math.max(2, Math.round((L - 2 * edge) / B.pitch));
    for (let i = 1; i < n; i++) {
      const u = edge + ((L - 2 * edge) * i) / n;
      put("solid", rect(u - B.w / 2, u + B.w / 2, edge, S - edge), top - B.h, top, T.part);
      put("solid", rect(u - B.fillet / 2, u + B.fillet / 2, edge, S - edge), top - B.h - B.filletH, top - B.h, T.deep);
    }
  } else if (style === "panel") {
    const P = CEILING.panel;
    // A lit reveal round the field, then tiles on an even grid with open reveals between them, a recessed light in a
    // bezel in every other cell.
    const f0 = edge + P.band;
    const fu = L - 2 * f0;
    const fv = S - 2 * f0;
    if (fu > 0.6 && fv > 0.6) {
      strip(c, rect(edge, L - edge, edge, S - edge), (P.band - P.strip) / 2, P.strip, top - 0.004, top - 0.001, accent, holes);
      const nu = Math.max(1, Math.round(fu / P.cell));
      const nv = Math.max(1, Math.round(fv / P.cell));
      const cu = fu / nu;
      const cv = fv / nv;
      for (let i = 0; i < nu; i++)
        for (let j = 0; j < nv; j++) {
          const u0 = f0 + i * cu + P.reveal / 2;
          const v0 = f0 + j * cv + P.reveal / 2;
          const tile = rect(u0, u0 + cu - P.reveal, v0, v0 + cv - P.reveal);
          const lit = (i + j) % 2 === 0 && !overlapsAny(tile, holes) && cu > 0.5 && cv > 0.5;
          if (!lit) {
            put("solid", tile, top - P.tile, top, T.part);
            continue;
          }
          const light = rect(u0 + P.bezel, u0 + cu - P.reveal - P.bezel, v0 + P.bezel, v0 + cv - P.reveal - P.bezel);
          for (const p of minusBoxes(tile, [light])) put("solid", p, top - P.tile, top, T.part);
          lamp(light, top - P.tile + P.recess, top - 0.002);
          hung.push({ r: light, y: top - P.tile });
        }
    }
  } else if (style === "acoustic") {
    const A = CEILING.baffle;
    // Two dark carrier channels across the room, and baffles along it hung from them on a steady pitch, their depths in
    // a three-beat rhythm; square downlights recessed in bezels between the baffles; a lit line round the field.
    const span = S - 2 * A.inset;
    const n = Math.max(2, Math.floor(span / A.pitch));
    const carriers = [A.inset + A.carrierAt, L - A.inset - A.carrierAt];
    for (const u of carriers) put("solid", rect(u - A.carrier / 2, u + A.carrier / 2, A.inset - 0.05, S - A.inset + 0.05), top - A.carrierH, top, T.deep);
    for (let j = 0; j <= n; j++) {
      const v = A.inset + (span * j) / n;
      const depth = Math.min(A.depths[j % A.depths.length], top - A.carrierH - DRONE_CLEAR);
      put("solid", rect(A.inset, L - A.inset, v - A.w / 2, v + A.w / 2), top - A.carrierH - depth, top - A.carrierH, T.part);
    }
    const nu = Math.max(1, Math.round((L - 2 * A.inset) / A.spots));
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < n; j += 2) {
        const u = A.inset + ((L - 2 * A.inset) * (i + 0.5)) / nu;
        if (carriers.some((q) => Math.abs(q - u) < A.can)) continue;
        const v = A.inset + (span * (j + 0.5)) / n;
        const can = rect(u - A.can / 2, u + A.can / 2, v - A.can / 2, v + A.can / 2);
        if (overlapsAny(can, holes)) continue;
        const light = rect(u - A.lamp / 2, u + A.lamp / 2, v - A.lamp / 2, v + A.lamp / 2);
        for (const p of minusBoxes(can, [light])) put("solid", p, top - A.canH, top, T.deep);
        lamp(light, top - A.canH + 0.004, top - 0.002);
      }
    strip(c, rect(edge, L - edge, edge, S - edge), 0.05, 0.03, top - 0.004, top - 0.001, accent, holes);
  }
  // Lights. Over the room's anchors: warm pendants in a row along each (wood rooms), one long linear light over a long
  // table elsewhere. With no anchor, a wood room hangs a pendant in every other bay down its middle.
  const attach = (r: Box) => hung.filter((h) => h.r[0] < r[2] && h.r[2] > r[0] && h.r[1] < r[3] && h.r[3] > r[1]).reduce((y, h) => Math.min(y, h.y), top);
  const pendant = (cx: number, cz: number, size: number, low: number) => {
    const P = CEILING.pendant;
    const at = (s: number): Box => [cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2];
    if (overlapsAny(at(size), holes)) return;
    const y = attach(at(P.canopy));
    c.box("solid", at(P.canopy), y - P.canopyH, y, T.deep);
    c.box("solid", at(P.cord), low + P.drum + P.cap - 0.01, y - P.canopyH + 0.005, T.deep);
    c.box("solid", at(size * 0.55), low + P.drum, low + P.drum + P.cap, T.deep);
    c.box("solid", at(size), low, low + P.drum, T.shade);
    c.box("lamp", at(size * 0.8), low - 0.006, low + 0.02, T.lamp);
  };
  const linear = (r: Box, low: number) => {
    const Q = CEILING.linear;
    const hz = r[2] - r[0] >= r[3] - r[1];
    const len = Math.min(Q.max, Math.max(Q.min, (hz ? r[2] - r[0] : r[3] - r[1]) * 0.7));
    const cx = (r[0] + r[2]) / 2;
    const cz = (r[1] + r[3]) / 2;
    const bar: Box = hz ? [cx - len / 2, cz - Q.w / 2, cx + len / 2, cz + Q.w / 2] : [cx - Q.w / 2, cz - len / 2, cx + Q.w / 2, cz + len / 2];
    if (overlapsAny(bar, holes)) return;
    c.box("solid", bar, low, low + Q.h, T.deep);
    const glow: Box = hz ? [bar[0] + 0.02, cz - Q.lit / 2, bar[2] - 0.02, cz + Q.lit / 2] : [cx - Q.lit / 2, bar[1] + 0.02, cx + Q.lit / 2, bar[3] - 0.02];
    c.box("lamp", glow, low - 0.006, low + 0.02, T.lamp);
    for (const k of [0.15, 0.85]) {
      const px = hz ? bar[0] + (bar[2] - bar[0]) * k : cx;
      const pz = hz ? cz : bar[1] + (bar[3] - bar[1]) * k;
      const rod: Box = [px - 0.006, pz - 0.006, px + 0.006, pz + 0.006];
      const y = attach([px - 0.05, pz - 0.05, px + 0.05, pz + 0.05]);
      c.box("solid", [px - 0.05, pz - 0.05, px + 0.05, pz + 0.05], y - 0.02, y, T.deep);
      c.box("solid", rod, low + Q.h - 0.01, y - 0.015, T.deep);
    }
  };
  const P = CEILING.pendant;
  for (const a of anchors) {
    const [ax0, az0, ax1, az1] = a.box;
    const hz = ax1 - ax0 >= az1 - az0;
    const long = hz ? ax1 - ax0 : az1 - az0;
    const short = hz ? az1 - az0 : ax1 - ax0;
    if (style !== "wood" && long >= CEILING.linear.min + 0.3) {
      linear(a.box, a.low);
      continue;
    }
    const n = Math.max(1, Math.min(3, Math.round(long / P.spacing)));
    const size = Math.min(P.max, Math.max(P.min, short * 0.32));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      pendant(hz ? ax0 + long * t : (ax0 + ax1) / 2, hz ? (az0 + az1) / 2 : az0 + long * t, size, a.low);
    }
  }
  // Over open floor, where a drone may fly, a pendant hangs no lower than the drones' clearance (its lamp 6 mm under
  // its drum): a short drop.
  if (style === "wood" && !anchors.length) {
    const n = Math.max(2, Math.round(L / CEILING.beam.pitch));
    for (let i = 0; i < n; i += 2) {
      const r = rect((L * (i + 0.5)) / n, (L * (i + 0.5)) / n, S / 2, S / 2);
      pendant(r[0], r[1], P.min + 0.06, Math.max(P.low, DRONE_CLEAR + 0.006));
    }
  }
}

// A ceiling's tones for a room: its style's, the skin and trim drawn a little toward the room's own palette.
function toned(style: CeilingStyle, tone?: string): { skin: string; part: string; deep: string; lamp: string; trim: string; shade: string } {
  const T = CEILING_TONES[style];
  const mix = (a: string, k: number) => (tone ? `#${new THREE.Color(a).lerp(new THREE.Color(tone), k).getHexString()}` : a);
  const trim = style === "wood" ? T.deep : style === "acoustic" ? T.part : mix("#e1e6ed", 0.1);
  return { skin: mix(T.skin, style === "acoustic" ? 0.08 : 0.16), part: mix(T.part, 0.06), deep: T.deep, lamp: T.lamp, trim, shade: style === "acoustic" ? "#2a2f3d" : style === "wood" ? "#e9dcc6" : "#dfe5ec" };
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
export function roofed(): Box[] {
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
  // The view frames' wall pieces (views.ts) stand from the cut height to their top, with the raised wall on them: a
  // raised wall of another wall meeting one (in a corner, in a T) stops at its faces up to there, as it stops at a
  // full wall's faces, so the two never run through one square with their faces on one plane.
  const frames = plans.map((p) => ({ box: viewBox(p, p.a, p.b, p.back, p.face), top: p.top + VIEWS.line + 0.002 }));
  const hit = (a: Box, b: Box) => a[0] < b[2] - 1e-6 && a[2] > b[0] + 1e-6 && a[1] < b[3] - 1e-6 && a[3] > b[1] + 1e-6;
  const solid = (b: Box, y0: number, y1: number) => {
    const into = fulls.filter((f) => hit(f, b));
    for (const p of clip(b, into)) {
      const over = frames.filter((f) => hit(f.box, p));
      for (const q of clip(p, over.map((f) => f.box))) c.box("solid", q, y0, y1, wall);
      for (const f of over) {
        const q: Box = [Math.max(p[0], f.box[0]), Math.max(p[1], f.box[1]), Math.min(p[2], f.box[2]), Math.min(p[3], f.box[3])];
        c.box("solid", q, Math.max(y0, f.top), y1, wall);
      }
    }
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
        // The sill encloses the low window strip the top-down view draws (0 to 0.35 m) and its frame cap on every side,
        // so they are hidden, not doubled: 3 mm proud of the wall's faces and 3 mm past the window's ends (into the wall
        // beside it, or past the wall's end where the window reaches it).
        const e = CEILING.enclose;
        c.box("solid", span(k.a - e, k.b + e, e), 0, WINDOW_SILL, wall);
        // The pane's ends stand in the sill and the head, so no face of it lies on theirs.
        c.box("glass", span(k.a + 0.01, k.b - 0.01, -(WALL_T / 2 - 0.008)), WINDOW_SILL - CEILING.bury, WINDOW_HEAD + CEILING.bury, STRUCTURE_COLORS.glass);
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
      // A little thinner than the head rail, so its top can stand inside the rail without sharing the rail's faces.
      const pane: Box = along ? [o.box[0] + 0.05, o.box[1] + 0.01, o.box[2] - 0.05, o.box[3] - 0.01] : [o.box[0] + 0.01, o.box[1] + 0.05, o.box[2] - 0.01, o.box[3] - 0.05];
      // The pane stands in the partition's cap (wall height minus 4 cm to 12 mm over it) and in the head rail.
      c.box("glass", pane, CUT_WALL_HEIGHT, top - 0.06 + CEILING.bury, STRUCTURE_COLORS.glass);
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
  const W = CEILING.well;
  const grow = (b: Box, g: number): Box => [b[0] - g, b[1] - g, b[2] + g, b[3] + g];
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
    const tone = FLOORS[id];
    for (const p of clip(r, mine)) c.box("solid", p, y0 - CEILING.skin, y0, toned(style, tone).skin);
    // The dressing keeps clear of the skylights' trim and of the partitions, which run up to the ceiling.
    const parts = house.obstacles.filter((o) => PARTITIONS[o.name] && overlapsAny(o.box, [r])).map((o) => o.box);
    dress(c, r, y0 - CEILING.skin, style, accent, [...mine.map((m) => grow(m, W.trim)), ...parts], anchorsIn(r), tone);
  }
  // Skylights: a well lined up through the slab to an upstand, the pane at its top split by mullions, a trim round
  // the opening on the ceiling.
  for (const s of house.skylights) {
    if (s.room === GREENHOUSE_ROOM) continue;
    const [x0, z0, x1, z1] = s.box;
    const skin = y0 - CEILING.skin;
    const top = y0 + CEILING.slab + W.up;
    const frame = STRUCTURE_COLORS.frame;
    const lin = W.liner;
    const trimTop = skin - CEILING.hang;
    for (const p of minusBoxes(grow(s.box, W.trim), [s.box])) c.box("solid", p, trimTop - W.trimH, trimTop, frame);
    // The liners run from the trim's underside to the upstand's top; the short sides' stop against the long ones.
    for (const p of [
      [x0, z0, x1, z0 + lin],
      [x0, z1 - lin, x1, z1],
      [x0, z0 + lin, x0 + lin, z1 - lin],
      [x1 - lin, z0 + lin, x1, z1 - lin],
    ] as Box[])
      c.box("solid", p, trimTop - W.trimH, top, CEILING_TONES.panel.skin);
    const pane: Box = [x0 + lin - CEILING.bury, z0 + lin - CEILING.bury, x1 - lin + CEILING.bury, z1 - lin + CEILING.bury];
    c.box("glass", pane, top - 0.03, top - 0.02, STRUCTURE_COLORS.glass);
    const nx = Math.max(1, Math.round((x1 - x0) / VIEWS.skylight.pane));
    const nz = Math.max(1, Math.round((z1 - z0) / VIEWS.skylight.pane));
    const m = VIEWS.skylight.mullion / 2;
    for (let i = 1; i < nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      c.box("solid", [x - m, z0 + lin, x + m, z1 - lin], top - 0.08, top - 0.032, frame);
    }
    for (let j = 1; j < nz; j++) {
      const z = z0 + ((z1 - z0) * j) / nz;
      c.box("solid", [x0 + lin, z - m, x1 - lin, z + m], top - 0.09, top - 0.082, frame);
    }
  }
  // Corridors: a coffer down the middle of every run, the ceiling dropped in soffits either side of it and a lit line
  // set up in the channel between them, all stopping round the drone docks, which hang from the slab.
  const K = CEILING.coffer;
  const docks = dockRecesses();
  const coffer = (kind: "solid" | "lamp", b: Box, y0: number, y1: number, hex: string) => {
    for (const p of clip(b, docks)) c.box(kind, p, y0, y1, hex);
  };
  for (const b of corridorRects()) {
    if (overlapsAny(b, own)) continue;
    const wide = b[2] - b[0] >= b[3] - b[1];
    const across = wide ? b[3] - b[1] : b[2] - b[0];
    const mid = wide ? (b[1] + b[3]) / 2 : (b[0] + b[2]) / 2;
    const span = (v0: number, v1: number, a0 = 0, a1 = 0): Box => (wide ? [b[0] + a0, v0, b[2] - a1, v1] : [v0, b[1] + a0, v1, b[3] - a1]);
    if (across < K.channel + 0.6) {
      const run = span(mid - K.lamp / 2, mid + K.lamp / 2, 0.4, 0.4);
      if (run[2] - run[0] > 0.2 && run[3] - run[1] > 0.02) coffer("lamp", run, y0 - 0.006, y0 - 0.001, CEILING_TONES.corridor.lamp);
      continue;
    }
    const lo = wide ? b[1] : b[0];
    const hi = wide ? b[3] : b[2];
    coffer("solid", span(lo, mid - K.channel / 2), y0 - K.drop, y0, K.soffit);
    coffer("solid", span(mid + K.channel / 2, hi), y0 - K.drop, y0, K.soffit);
    const run = span(mid - K.lamp / 2, mid + K.lamp / 2, 0.4, 0.4);
    if (run[2] - run[0] > 0.2) coffer("lamp", run, y0 - 0.012, y0 - 0.002, CEILING_TONES.corridor.lamp);
  }
}

// The furniture a room hangs its lights over: its tables, its bed, its sofas' low tables, from the layout. (The bar's
// counter carries its own lit rack.)
export const PENDANT_OVER: Record<string, number> = {
  dining_table: CEILING.pendant.low,
  kitchen_island: CEILING.pendant.low,
  studio_table: CEILING.pendant.low,
  obsidian_table: CEILING.pendant.low,
  pool_table: CEILING.pendant.low,
  craft_table: CEILING.pendant.low,
  workbench: CEILING.pendant.low,
  puzzle_table: CEILING.pendant.low,
  drawing_table: CEILING.pendant.low,
  light_table: CEILING.pendant.low,
  massage_table: CEILING.pendant.low,
  bed: CEILING.pendant.soft,
  coffee_table: CEILING.pendant.soft,
  "plan masasi": CEILING.pendant.low,
  "lab tezgahi": CEILING.pendant.low,
  "kokteyl masasi": CEILING.pendant.low,
  "sarap masasi": CEILING.pendant.low,
  "bistro masasi": CEILING.pendant.low,
  "lounge sehpasi": CEILING.pendant.soft,
  sehpa: CEILING.pendant.soft,
};

export function anchorsIn(r: Box): Anchor[] {
  const inside = (b: Box) => b[0] >= r[0] - 0.01 && b[2] <= r[2] + 0.01 && b[1] >= r[1] - 0.01 && b[3] <= r[3] + 0.01;
  return [...house.items.map((i) => ({ kind: i.item, box: i.box })), ...house.obstacles.map((o) => ({ kind: o.name, box: o.box }))].filter((a) => PENDANT_OVER[a.kind] !== undefined && inside(a.box)).map((a) => ({ box: a.box, low: PENDANT_OVER[a.kind] }));
}

// How each room dresses its doors in first person, after its ceiling's style: oak-toned leaves with dark oak mouldings
// and brass pulls in the warm wood rooms, pale leaves with grey mouldings in the working rooms, dark leaves with warm
// pulls where there is sound or a screen. The casing round the opening and the saddle under it follow the same style.
export const DOOR_STYLES: Record<"wood" | "panel" | "acoustic", DoorStyle & { casing: string }> = {
  wood: { leaf: "#f4d9b6", trim: "#8f6440", handle: "#d4aa5f", casing: "#a8794c" },
  panel: { leaf: "#ffffff", trim: "#c5ccd6", handle: "#6b7482", casing: "#dde2e9" },
  acoustic: { leaf: "#6b7390", trim: "#2a2f3d", handle: "#c9a46a", casing: "#363c4e" },
};

export const CASING = { w: 0.07, proud: 0.018, saddle: { h: 0.012, over: 0.02, tone: "#9aa4b3" } };

// How a room dresses its doors in first person: the leaf's tint (over the door colour), its mouldings and its pull.
export type DoorStyle = { leaf: string; trim: string; handle: string };

// The doors first person dresses: every house door but the terrace's glass doors and the greenhouse's.
export function dressedDoor(room: string): boolean {
  return !GLASS_DOORS.has(room) && room !== GREENHOUSE_ROOM;
}

// A door leaf's dress, in the leaf's own frame: u along the leaf from its middle, v across it from its middle, y up
// from the floor; sizes likewise. Both faces get two raised panel frames (a lower and an upper one) and a pull bar on
// two stand-offs near the leaf's trailing edge (the one left at the opening when it slides away).
export const DOOR_DRESS = { bar: 0.035, proud: 0.006, inset: 0.09, low: [0.14, 0.98] as [number, number], high: [1.1, 1.86] as [number, number], pull: { w: 0.024, h: 0.42, y: 0.82, proud: 0.04, edge: 0.085, stand: 0.018 }, fill: 0.4 };

export type DressPiece = { u: number; v: number; y: number; su: number; sv: number; sy: number; part: "trim" | "handle" };

export function leafDress(width: number, height: number, dir: number): DressPiece[] {
  const D = DOOR_DRESS;
  const t = DOOR_LEAF_T / 2;
  const out: DressPiece[] = [];
  const x0 = -width / 2 + D.inset;
  const x1 = width / 2 - D.inset;
  const top = Math.min(D.high[1], height - 0.3);
  for (const side of [-1, 1]) {
    const v = side * (t + D.proud / 2);
    for (const [y0, y1] of [D.low, [D.high[0], top]] as [number, number][]) {
      if (y1 - y0 < 0.2 || x1 - x0 < 0.15) continue;
      out.push({ u: 0, v, y: y0 + D.bar / 2, su: x1 - x0, sv: D.proud, sy: D.bar, part: "trim" });
      out.push({ u: 0, v, y: y1 - D.bar / 2, su: x1 - x0, sv: D.proud, sy: D.bar, part: "trim" });
      // The stiles stand between the rails; their ends meet the rails' edges.
      for (const u of [x0 + D.bar / 2, x1 - D.bar / 2]) out.push({ u, v, y: (y0 + y1) / 2, su: D.bar, sv: D.proud, sy: y1 - y0 - 2 * D.bar, part: "trim" });
    }
    const P = D.pull;
    const u = -dir * (width / 2 - P.edge);
    out.push({ u, v: side * (t + P.proud - P.w / 2), y: P.y + P.h / 2, su: P.w, sv: P.w, sy: P.h, part: "handle" });
    for (const y of [P.y + 0.05, P.y + P.h - 0.05]) out.push({ u, v: side * (t + (P.proud - P.w) / 2), y, su: P.stand, sv: P.proud - P.w + 0.002, sy: P.stand, part: "handle" });
  }
  return out;
}

// A material that lights itself a little in its own (instance) colour, as the raised walls do (CEILING.fill): a door
// in a corridor the sun never reaches still reads.
function filled(color: THREE.ColorRepresentation, roughness: number, metalness = 0): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive: new THREE.Color(DOOR_DRESS.fill, DOOR_DRESS.fill, DOOR_DRESS.fill) });
  m.onBeforeCompile = (s) => {
    // After the instance colour has tinted the diffuse colour.
    s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n\ttotalEmissiveRadiance = emissive * diffuseColor.rgb;");
  };
  m.customProgramCacheKey = () => "door-fill";
  return m;
}

// First person's door dress for the house's leaves (building.ts dressDoors): every dressed leaf's mouldings and pull
// in one instanced mesh coloured per room, moved with the leaf; the leaves tinted in their room's tone.
export function doorDress(leaves: DoorLeaf[], panels: THREE.InstancedMesh, plain: THREE.Material): DoorDress {
  const pieces = leaves.map((l) => (l.glass || !dressedDoor(l.room) ? [] : leafDress(l.width, FIRST_PERSON_DOOR_HEAD - 0.03, l.dir)));
  const first: number[] = [];
  let n = 0;
  for (const p of pieces) {
    first.push(n);
    n += p.length;
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), filled("#ffffff", 0.5, 0.1), Math.max(1, n));
  mesh.name = "door.dress";
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.count = n;
  const c = new THREE.Color();
  pieces.forEach((p, k) => {
    const s = doorStyle(leaves[k].room);
    p.forEach((q, j) => mesh.setColorAt(first[k] + j, c.set(q.part === "handle" ? s.handle : s.trim)));
  });
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const still = new THREE.Quaternion();
  const none = new THREE.Matrix4().makeScale(0, 0, 0);
  const leaf = filled(STRUCTURE_COLORS.door, 0.45);
  return {
    mesh,
    solid(on) {
      mesh.visible = on;
      panels.material = on ? leaf : plain;
      leaves.forEach((l, k) => panels.setColorAt(k, c.set(on && dressedDoor(l.room) ? doorStyle(l.room).leaf : "#ffffff")));
      if (panels.instanceColor) panels.instanceColor.needsUpdate = true;
    },
    place(k, x, z, alongX, on) {
      pieces[k].forEach((q, j) => {
        mesh.setMatrixAt(first[k] + j, on ? m.compose(at.set(x + (alongX ? q.u : q.v), q.y, z + (alongX ? q.v : q.u)), still, size.set(alongX ? q.su : q.sv, q.sy, alongX ? q.sv : q.su)) : none);
      });
    },
    placed() {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    },
  };
}

export function doorStyle(room: string): DoorStyle & { casing: string } {
  const s = CEILING_STYLES[room] ?? "panel";
  return DOOR_STYLES[s === "wood" || s === "acoustic" ? s : "panel"];
}

// A casing round every dressed door on both faces of its wall (two jambs up to the head and a head between them,
// standing proud of the wall), and a low saddle across the opening on the threshold plate. The jambs stop at any wall
// or partition they would run into.
export function doorCasings(c: Collector): void {
  const C = CASING;
  const head = CEILING.doorHead;
  const walls = [...uniqueWalls().map((w) => w.box), ...house.obstacles.filter((o) => PARTITIONS[o.name]).map((o) => o.box)];
  for (const d of doorInfos()) {
    if (!dressedDoor(d.room)) continue;
    const hex = doorStyle(d.room).casing;
    const half = WALL_T / 2;
    const at = (s: number, e: number, n0: number, n1: number): Box => (d.horizontal ? [s, d.line + n0, e, d.line + n1] : [d.line + n0, s, d.line + n1, e]);
    for (const side of [-1, 1]) {
      const n0 = side < 0 ? -half - C.proud : half;
      const n1 = side < 0 ? -half : half + C.proud;
      for (const [s, e] of [
        [d.a - C.w, d.a],
        [d.b, d.b + C.w],
      ] as [number, number][]) {
        const jamb = at(s, e, n0, n1);
        for (const p of minusBoxes(jamb, walls)) c.box("solid", p, 0, head + C.w, hex);
      }
      c.box("solid", at(d.a, d.b, n0, n1), head, head + C.w, hex);
    }
    // The saddle sits on the threshold plate (8 mm, building.ts) inside the jambs' line.
    const o = half + C.saddle.over;
    c.box("solid", at(d.a, d.b, -o, o), 0.004, 0.004 + C.saddle.h, C.saddle.tone);
  }
}

// The house's first-person layer: ceilings and raised walls, a few merged meshes, and beside them the corridors' wall
// dress (corridor-walls.ts) in two more, with the same materials.
export function buildHouseCeilings(): THREE.Group {
  const group = new THREE.Group();
  group.name = "firstperson.house";
  const shell = new THREE.Group();
  shell.name = "ceilings.house";
  const c = new Collector();
  houseCeilings(c);
  raisedWalls(c);
  doorCasings(c);
  const mats = ceilingMaterials();
  for (const m of c.meshes("ceilings.house", mats)) shell.add(m);
  const dress = new THREE.Group();
  dress.name = "hall.walls";
  const hall = new Collector();
  corridorWalls(hall);
  for (const m of hall.meshes("hall.walls", mats)) dress.add(m);
  group.add(shell, dress);
  return group;
}
