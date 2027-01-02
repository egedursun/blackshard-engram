import * as THREE from "three";
import { DOOR_SIDE, clip, house, houseBounds, overlaps, type Box, type HouseWall, type Side } from "../house";
import { PARTITIONS } from "../items/catalog";
import { WINDOW_HEAD, WINDOW_SILL, typewriters, type Point } from "../layout";
import { LEDGE, buildExterior, type Exterior } from "./exterior";
import type { Seen } from "./motion";
import { buildSpace, type Opening, type Space } from "./space";
import { keepClass, materialClass } from "./instancer";
import { contactShadows, wallOcclusion } from "./shading";
import { G, markGeometry } from "../items/kit";
import { FLOORS, FLOOR_CHECKER, FLOOR_PATTERNS, GLOW, PANELS, QUALITY, QUALITY_PRESETS, ROOM_ACCENT, ROOM_LINE, RUG_STYLE, RUG_TONES, SCONCE, STANDOFF, STRUCTURE, WINDOW_GLOW, type FloorPattern, type Quality } from "./theme";
import { FACET } from "../items/blocky-rules";
import * as Facet from "../items/facet";
import { mergeSafe } from "./geometry";

export const FULL_WALL_HEIGHT = 3.0;
export const CUT_WALL_HEIGHT = house.wall_cut_height;
export const GLASS_WALL_HEAD = 2.78;
export const WALL_T = 0.16;
export const HULL_MARGIN = LEDGE;
export const HULL_DEPTH = 2.0;
export const TILE = 1.0;
export const DOOR_TRIGGER = 1.7;
export const DOOR_RATE = 7;
export const DOOR_LEAF_T = 0.05;
export const DOOR_GAP = 0.02;
export const DOUBLE_DOOR = 1.2;
export const CUT_STRIP_W = 0.03;
// The first-person door head under the lintels over every door (scene/ceilings.ts): the layout's, which the drone planner reads too.
export const FIRST_PERSON_DOOR_HEAD = house.door_head;
export const NO_CONTACT = new Set(["glass_wall", "bowling_lane", "bowling pisti"]);
export const HULL_DECK = { corner: 0.5, panel: 1.2, seam: 0.018, proud: 0.006, light: [-0.165, -0.145] as [number, number], base: [-0.99, -0.975] as [number, number], mid: -0.56, lip: 0.012 };
export const WALKABLE = new Set(["robot_bay", "jump_rope", "yoga_mat"]);
export const HULL_MARK = { height: 0.62, y: -0.62, plate: 0.62, clear: 0.9, proud: 0.008 };
export const TERRACE = { room: "teras", head: 2.6, curb: 0.12, bay: 1.9, post: 0.036, rail: 0.04, rise: 1.2, ribs: 2, rib: 0.011, lantern: 0.42, shoulder: 0.6, glass: 0.1, dome: 0.07, strip: 0.02 };
export const GLASS_DOORS = new Set([TERRACE.room]);
export const COURT = "avlu";
export const GREENHOUSE_ROOM = "sera";
export const RESERVED = "ayrilmis";

const OUTER = houseBounds();
export const INNER: Box = [OUTER[0] + WALL_T, OUTER[1] + WALL_T, OUTER[2] - WALL_T, OUTER[3] - WALL_T];

export const COLORS = STRUCTURE;

export const ROOM_TINTS: Record<string, string> = FLOORS;

export const ROOM_NAMES: Record<string, { tr: string; en: string }> = {
  kutuphane: { tr: "Kütüphane", en: "Library" },
  komuta: { tr: "Komuta", en: "Command" },
  atolye: { tr: "Atölye", en: "Workshop" },
  inceleme: { tr: "İnceleme", en: "Review" },
  robot: { tr: "Robotlar", en: "Robots" },
  salon: { tr: "Salon", en: "Living room" },
  yatak: { tr: "Yatak odası", en: "Bedroom" },
  banyo: { tr: "Banyo", en: "Bathroom" },
  spor: { tr: "Spor odası", en: "Gym" },
  gorusme: { tr: "Görüşme", en: "Meeting room" },
  lab: { tr: "Laboratuvar", en: "Laboratory" },
  muzik: { tr: "Müzik odası", en: "Music room" },
  teras: { tr: "Teras", en: "Terrace" },
  bar: { tr: "Bar", en: "Bar" },
  oyun: { tr: "Oyun odası", en: "Game room" },
  sinema: { tr: "Sinema odası", en: "Cinema room" },
  hobi: { tr: "Hobi odası", en: "Hobby room" },
  bowling: { tr: "Bowling salonu", en: "Bowling alley" },
  okculuk: { tr: "Okçuluk alanı", en: "Archery range" },
  sera: { tr: "Sera", en: "Greenhouse" },
  spa: { tr: "Spa merkezi", en: "Spa center" },
  makine: { tr: "Yaşam destek odası", en: "Life support room" },
  dans: { tr: "Dans stüdyosu", en: "Dance studio" },
  karaoke: { tr: "Karaoke odası", en: "Karaoke room" },
  mutfak: { tr: "Mutfak atölyesi", en: "Cooking studio" },
};

export type Rug = { box: Box; color: string; inner: string; radius: number; kind: "rug" | "platform" | "runner" | "mark" };

type RugSpot = Rug & { room: string };

const rug = (room: string, box: Box, tone: keyof typeof RUG_TONES, radius: number, kind: Rug["kind"] = "rug"): RugSpot => ({ room, box, ...RUG_TONES[tone], radius, kind });

const RUG_SPOTS: RugSpot[] = [
  rug("bar", [0.2, 3.85, 2.6, 5.35], "bar", 0.18),
  rug("bar", [4.9, 3.85, 7.3, 5.35], "bar", 0.18),
  rug("bar", [3.25, 3.2, 4.25, 8.95], "bar", 0.12, "runner"),
  rug("kutuphane", [1.7, 2.05, 3.9, 6.15], "library", 0.2),
  rug("kutuphane", [8.1, 2.05, 10.3, 6.15], "library", 0.2),
  rug("salon", [0.9, 1.59, 5.0, 4.99], "salon", 0.25),
  rug("yatak", [2.75, 3.58, 5.35, 5.63], "bedroom", 0.22),
  rug("gorusme", [0.8, 3.88, 2.7, 5.98], "meeting", 0.12),
  rug("gorusme", [4.3, 3.88, 6.2, 5.98], "meeting", 0.12),
  rug("gorusme", [7.8, 3.88, 9.7, 5.98], "meeting", 0.12),
  rug("gorusme", [11.3, 3.88, 13.2, 5.98], "meeting", 0.12),
  rug("oyun", [0.22, 2.0, 4.4, 5.2], "arcade", 0.2),
  rug("oyun", [7.4, 1.1, 10.6, 4.95], "felt", 0.2),
  rug("oyun", [5.6, 8.02, 11.2, 11.22], "mat", 0.12),
  rug("oyun", [4.75, 1.88, 6.45, 4.02], "tatami", 0.12),
  rug("muzik", [3.3, 2.54, 6.4, 7.24], "music", 0.22),
  rug("teras", [0.3, 4.93, 2.85, 6.68], "terrace", 0.2),
  rug("teras", [4.05, 1.43, 6.45, 3.43], "terrace", 0.2),
  rug("okculuk", [0.36, 3.1, 10.13, 5.81], "turf", 0.06, "runner"),
  rug("okculuk", [0.36, 6.13, 10.13, 8.84], "turf", 0.06, "runner"),
  rug("okculuk", [0.36, 9.16, 10.13, 11.88], "turf", 0.06, "runner"),
  rug("okculuk", [10.17, 2.98, 10.23, 12.0], "typing", 0, "mark"),
  { room: "lab", box: [3.41, 2.23, 10.51, 3.73], color: COLORS.platform, inner: COLORS.platformGlow, radius: 0.3, kind: "platform" },
  rug("dans", [-2.96, 0.52, -0.5, 1.48], "bar", 0.18),
  rug("karaoke", [2.2, 5.3, 5.56, 8.4], "karaoke", 0.12),
  rug("karaoke", [0.9, 2.95, 4.8, 3.9], "lobby", 0.12, "runner"),
  rug("mutfak", [1.25, 5.95, 4.05, 8.05], "kitchen", 0.12),
  rug("mutfak", [3.15, 10.12, 5.65, 11.84], "bar", 0.18),
  rug("mutfak", [6.95, 10.12, 9.45, 11.84], "bar", 0.18),
];

// hall: the shortest corridor run between two rooms that gets a runner, end: how far it stops short of each end.
export const RUNNER = { inset: 3.6, width: 0.7, lead: { inset: 2.8, width: 0.75 }, hall: 6, end: 0.9 };

function runners(): Rug[] {
  const tone = { color: RUG_TONES.runner.color, inner: RUG_TONES.runner.inner, radius: 0.18, kind: "runner" as const };
  const out: Rug[] = corridorBoxes().map((b, k) => {
    const { inset, width } = k === 0 ? RUNNER.lead : RUNNER;
    const mid = (b[1] + b[3]) / 2;
    return { ...tone, box: [b[0] + inset, mid - width / 2, b[2] - RUNNER.inset, mid + width / 2] };
  });
  // Down the middle of every corridor run between two rooms, wherever nothing stands on its band.
  for (const b of corridorRects()) {
    const mid = (b[0] + b[2]) / 2;
    const r: Box = [mid - RUNNER.width / 2, b[1] + RUNNER.end, mid + RUNNER.width / 2, b[3] - RUNNER.end];
    if (b[3] - b[1] >= RUNNER.hall && b[3] - b[1] > b[2] - b[0] && ![...house.items, ...house.obstacles].some((t) => overlaps(t.box, r))) out.push({ ...tone, box: r });
  }
  return out;
}

export const RUGS: Rug[] = [
  ...RUG_SPOTS.map(({ room, box, ...rest }): Rug => {
    const r = house.rooms[room] ?? house.spaces[room];
    return { ...rest, box: [r.x + box[0], r.y + box[1], r.x + box[2], r.y + box[3]] };
  }),
  ...runners(),
];

export type WallPiece = { box: Box; y0: number; y1: number; glass: boolean; kind: "wall" | "partition" | "glass-partition"; outer: Side | null; height: "full" | "cut" };
export type DoorInfo = { room: string; side: Side; a: number; b: number; line: number; center: Point; horizontal: boolean };

function horizontal(b: Box): boolean {
  return b[2] - b[0] >= b[3] - b[1];
}

function sameBox(a: Box, b: Box): boolean {
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
}

export function uniqueWalls(): HouseWall[] {
  const out: HouseWall[] = [];
  for (const w of house.walls) if (!out.some((o) => sameBox(o.box, w.box))) out.push(w);
  return out;
}

export const glassWallSpans: { side: Side; a: number; b: number }[] = house.items
  .filter((i) => i.item === "glass_wall")
  .map((i) => (i.box[2] - i.box[0] < i.box[3] - i.box[1] ? { side: "left" as Side, a: i.box[1], b: i.box[3] } : { side: "top" as Side, a: i.box[0], b: i.box[2] }));

export function isGlassWall(side: Side, a: number, b: number): boolean {
  return glassWallSpans.some((g) => g.side === side && Math.abs(g.a - a) < 0.05 && Math.abs(g.b - b) < 0.05);
}

export function wallPieces(): WallPiece[] {
  const out: WallPiece[] = [];
  for (const wall of uniqueWalls()) {
    const h = wall.height === "full" ? FULL_WALL_HEIGHT : CUT_WALL_HEIGHT;
    const along = horizontal(wall.box);
    const a0 = along ? wall.box[0] : wall.box[1];
    const a1 = along ? wall.box[2] : wall.box[3];
    const make = (s: number, e: number, y0: number, y1: number, glass = false): WallPiece => ({
      box: along ? [s, wall.box[1], e, wall.box[3]] : [wall.box[0], s, wall.box[2], e],
      y0,
      y1,
      glass,
      kind: "wall",
      outer: wall.outer,
      height: wall.height,
    });
    const mine = house.windows.filter((o) => wall.outer === o.side && o.b > a0 && o.a < a1).sort((p, q) => p.a - q.a);
    let cursor = a0;
    for (const o of mine) {
      const s = Math.max(o.a, a0);
      const e = Math.min(o.b, a1);
      if (s > cursor) out.push(make(cursor, s, 0, h));
      if (wall.height === "full") {
        if (isGlassWall(o.side, o.a, o.b)) out.push(make(s, e, GLASS_WALL_HEAD, h));
        else {
          out.push(make(s, e, 0, WINDOW_SILL));
          out.push(make(s, e, WINDOW_HEAD, h));
        }
      } else out.push(make(s, e, 0, h, true));
      cursor = e;
    }
    if (a1 > cursor) out.push(make(cursor, a1, 0, h));
  }
  for (const o of house.obstacles) {
    const kind = PARTITIONS[o.name];
    if (!kind) continue;
    out.push({ box: o.box, y0: 0, y1: CUT_WALL_HEIGHT, glass: kind === "glass", kind: kind === "glass" ? "glass-partition" : "partition", outer: null, height: "cut" });
  }
  return out.filter((p) => p.box[2] - p.box[0] > 1e-3 && p.box[3] - p.box[1] > 1e-3);
}

export function skyOpenings(): Opening[] {
  return house.windows
    .filter((o) => uniqueWalls().some((w) => w.height === "full" && w.outer === o.side))
    .map((o) => {
      const glass = isGlassWall(o.side, o.a, o.b);
      return { side: o.side, a: o.a, b: o.b, y0: glass ? 0 : WINDOW_SILL, y1: glass ? GLASS_WALL_HEAD : WINDOW_HEAD };
    });
}

export function doorInfos(): DoorInfo[] {
  return house.doors.map((d) => {
    const r = house.rooms[d.room];
    const side = DOOR_SIDE[d.side];
    const hz = side === "top" || side === "bottom";
    const line = side === "top" ? r.y - WALL_T / 2 : side === "bottom" ? r.y + r.h + WALL_T / 2 : side === "left" ? r.x - WALL_T / 2 : r.x + r.w + WALL_T / 2;
    const mid = (d.a + d.b) / 2;
    return { room: d.room, side, a: d.a, b: d.b, line, horizontal: hz, center: hz ? { x: mid, y: line } : { x: line, y: mid } };
  });
}

function wallCover(door: DoorInfo, from: number, to: number): boolean {
  const band: Box = door.horizontal ? [from, door.line - 0.02, to, door.line + 0.02] : [door.line - 0.02, from, door.line + 0.02, to];
  const hits = uniqueWalls().filter((w) => overlaps(w.box, band));
  let cursor = from;
  const spans = hits.map((w) => (door.horizontal ? [w.box[0], w.box[2]] : [w.box[1], w.box[3]])).sort((p, q) => p[0] - q[0]);
  for (const [s, e] of spans) if (s <= cursor + 1e-6) cursor = Math.max(cursor, e);
  return cursor >= to - 1e-6;
}

export type Leaf = { door: number; closed: Box; dir: number; travel: number };

export function doorLeaves(): Leaf[] {
  const leaves: Leaf[] = [];
  doorInfos().forEach((d, k) => {
    const width = d.b - d.a;
    const t = DOOR_LEAF_T / 2;
    const span = (s: number, e: number): Box => (d.horizontal ? [s, d.line - t, e, d.line + t] : [d.line - t, s, d.line + t, e]);
    if (width >= DOUBLE_DOOR && wallCover(d, d.a - width / 2, d.a) && wallCover(d, d.b, d.b + width / 2)) {
      const mid = (d.a + d.b) / 2;
      leaves.push({ door: k, closed: span(d.a, mid - DOOR_GAP / 2), dir: -1, travel: width / 2 });
      leaves.push({ door: k, closed: span(mid + DOOR_GAP / 2, d.b), dir: 1, travel: width / 2 });
      return;
    }
    const dir = wallCover(d, d.b, d.b + width) ? 1 : -1;
    leaves.push({ door: k, closed: span(d.a, d.b), dir, travel: width });
  });
  return leaves;
}

export function doorOpenTarget(door: DoorInfo, actors: Point[]): number {
  return actors.some((p) => Math.hypot(p.x - door.center.x, p.y - door.center.y) < DOOR_TRIGGER) ? 1 : 0;
}

export function hullBox(): Box {
  const b = houseBounds();
  return [b[0] - HULL_MARGIN, b[1] - HULL_MARGIN, b[2] + HULL_MARGIN, b[3] + HULL_MARGIN];
}

export function corridorBoxes(): Box[] {
  const rows = Object.values(house.rooms);
  const bands = [...new Set(rows.map((r) => r.y))].sort((a, b) => a - b);
  const out: Box[] = [];
  for (let k = 0; k < bands.length - 1; k++) {
    const above = Math.max(...rows.filter((r) => r.y === bands[k]).map((r) => r.y + r.h)) + WALL_T;
    const below = bands[k + 1] - WALL_T;
    out.push([INNER[0], above, INNER[2], below]);
  }
  return out;
}

export function roomOf(x: number, y: number): string {
  for (const [id, r] of Object.entries(house.rooms)) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return id;
  return "koridor";
}

export function courtRects(): Box[] {
  return Object.values(house.spaces).map((r): Box => [r.x, r.y, r.x + r.w, r.y + r.h]);
}

export function corridorRects(): Box[] {
  const inner = INNER;
  const rooms = [
    ...Object.values(house.rooms).map((r): Box => [r.x - WALL_T, r.y - WALL_T, r.x + r.w + WALL_T, r.y + r.h + WALL_T]),
    ...courtRects(),
  ];
  const xs = [...new Set([inner[0], inner[2], ...rooms.flatMap((r) => [r[0], r[2]])])].filter((v) => v >= inner[0] && v <= inner[2]).sort((a, b) => a - b);
  const ys = [...new Set([inner[1], inner[3], ...rooms.flatMap((r) => [r[1], r[3]])])].filter((v) => v >= inner[1] && v <= inner[3]).sort((a, b) => a - b);
  const out: Box[] = [];
  for (let j = 0; j < ys.length - 1; j++) {
    let run: Box | null = null;
    for (let i = 0; i < xs.length - 1; i++) {
      const cx = (xs[i] + xs[i + 1]) / 2;
      const cy = (ys[j] + ys[j + 1]) / 2;
      const free = !rooms.some((r) => cx > r[0] && cx < r[2] && cy > r[1] && cy < r[3]);
      if (free && run) run[2] = xs[i + 1];
      else if (free) run = [xs[i], ys[j], xs[i + 1], ys[j + 1]];
      else if (run) {
        out.push(run);
        run = null;
      }
    }
    if (run) out.push(run);
  }
  return out;
}

const std = (color: string, roughness = 0.6, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });

class Collector {
  private lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(material: THREE.Material, geo: THREE.BufferGeometry, x: number, y: number, z: number, rotY = 0): void {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()) as THREE.BufferGeometry;
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    const cls = materialClass(material);
    if (cls) {
      const c = (material as THREE.MeshStandardMaterial).color;
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    }
    const key = cls ?? material;
    const list = this.lists.get(key) ?? [];
    list.push(g);
    this.lists.set(key, list);
  }
  box(material: THREE.Material, b: Box, y0: number, y1: number): void {
    this.add(material, new THREE.BoxGeometry(b[2] - b[0], y1 - y0, b[3] - b[1]), (b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  }
  bevel(material: THREE.Material, b: Box, y0: number, y1: number, r?: number): void {
    this.add(material, G.bev(b[2] - b[0], y1 - y0, b[3] - b[1], r), (b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  }
  meshes(name: string, shadow = true): THREE.Mesh[] {
    return [...this.lists.entries()].map(([m, list]) => {
      const mesh = new THREE.Mesh(mergeSafe(list), m);
      mesh.name = name;
      mesh.castShadow = shadow && !m.transparent;
      mesh.receiveShadow = true;
      return mesh;
    });
  }
}

function roundedRect(w: number, d: number, r: number, depth: number, holes: { at: [number, number]; boxes: Box[] } | null = null): THREE.ExtrudeGeometry {
  const shape = Facet.chamferRect(w, d, r * FACET.tangent);
  for (const b of holes?.boxes ?? []) shape.holes.push(new THREE.Path([0, 1, 3, 2].map((k) => new THREE.Vector2(b[k < 2 ? 0 : 2] - holes!.at[0], holes!.at[1] - b[k % 2 ? 3 : 1]))));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: FACET.curve });
  g.rotateX(-Math.PI / 2);
  return g;
}

export const SUNKEN = new Set(["swimming_pool"]);

export function sunkenBoxes(): Box[] {
  return house.items.filter((i) => SUNKEN.has(i.item)).map((i) => [i.box[0], i.box[1], i.box[2], i.box[3]] as Box);
}

// The parts of b left once the holes are cut out of it. Each hole is clipped to the piece it cuts first: a hole that
// reaches past a piece's edge (a full wall a low wall runs into, a roofed room's margin past the slab) would otherwise
// stretch the side pieces out to the hole's own length, far outside b.
export function minusBoxes(b: Box, holes: Box[]): Box[] {
  return holes.reduce<Box[]>(
    (out, q) =>
      out.flatMap((r): Box[] => {
        const h: Box = [Math.max(q[0], r[0]), Math.max(q[1], r[1]), Math.min(q[2], r[2]), Math.min(q[3], r[3])];
        return h[0] >= h[2] || h[1] >= h[3] ? [r] : ([[r[0], r[1], r[2], h[1]], [r[0], h[3], r[2], r[3]], [r[0], h[1], h[0], h[3]], [h[2], h[1], r[2], h[3]]] as Box[]).filter((p) => p[2] > p[0] && p[3] > p[1]);
      }),
    [b],
  );
}

// The parts of [a, b] outside the cuts.
export function spansOutside(a: number, b: number, cuts: [number, number][]): [number, number][] {
  let out: [number, number][] = [[a, b]];
  for (const [p, q] of cuts) out = out.flatMap(([s, e]): [number, number][] => (q <= s || p >= e ? [[s, e]] : ([[s, Math.min(p, e)], [Math.max(q, s), e]] as [number, number][]).filter(([x, y]) => y - x > 1e-6)));
  return out;
}

type FloorRect = { box: Box; color: string; origin: [number, number]; pattern: FloorPattern };

const BASE_TILE: FloorPattern = { kind: "tile", size: TILE };

export function floorRects(): FloorRect[] {
  const rooms = Object.entries(house.rooms).map(([id, r]): FloorRect => ({ box: [r.x, r.y, r.x + r.w, r.y + r.h], color: ROOM_TINTS[id], origin: [r.x, r.y], pattern: FLOOR_PATTERNS[id] ?? BASE_TILE }));
  const corridors = corridorRects().map((b): FloorRect => ({ box: b, color: ROOM_TINTS.koridor, origin: [0, 0], pattern: BASE_TILE }));
  const paving = Object.values(house.spaces).map((r): FloorRect => {
    const key = r.kind === "court" ? COURT : RESERVED;
    return { box: [r.x, r.y, r.x + r.w, r.y + r.h], color: ROOM_TINTS[key], origin: [r.x, r.y], pattern: FLOOR_PATTERNS[key] ?? BASE_TILE };
  });
  return [...rooms, ...corridors, ...paving];
}

export type Building = {
  group: THREE.Group;
  space: Space;
  exterior: Exterior;
  update(time: number, dt: number, actors: Point[]): void;
  doorOpen(): number[];
  moving(seen: Seen): boolean;
  lamps: { x: number; z: number }[];
  fill: THREE.Material;
  // Resolves once the parts built after the house is on screen (the greenhouse shell) are in the group.
  ready: Promise<void>;
  // First person (scene/first-person-view.ts): the door leaves stand at door height instead of the cut height.
  setSolid(on: boolean): void;
  // First person's door dress (scene/ceilings.ts doorDress), given once when first person's layer loads; shown only
  // while solid. Built by the lazy layer so none of it is in the startup bundle.
  dressDoors(make: (leaves: DoorLeaf[], panels: THREE.InstancedMesh, plain: THREE.Material) => DoorDress): void;
};

// A door leaf as first person's door dress needs it: its room, its width, the way it slides, whether it is glass.
export type DoorLeaf = { room: string; width: number; dir: number; glass: boolean };

export type DoorDress = {
  // The dress's mesh, added to the building.
  mesh: THREE.Object3D;
  // Places leaf k's dress at the leaf's middle (x, z), the leaf running along x or z; `on`: first person is on.
  place(k: number, x: number, z: number, alongX: boolean, on: boolean): void;
  // Every leaf has been placed.
  placed(): void;
  // First person starts (true) or ends: shows the dress, tints the leaves in their rooms' tones or back to plain.
  solid(on: boolean): void;
};

export function roomLines(): { room: string; box: Box }[] {
  const doors = doorInfos();
  const out: { room: string; box: Box }[] = [];
  for (const [id, r] of Object.entries(house.rooms)) {
    const edges: { side: Side; at: number; a0: number; a1: number }[] = [
      { side: "top", at: r.y, a0: r.x, a1: r.x + r.w },
      { side: "bottom", at: r.y + r.h, a0: r.x, a1: r.x + r.w },
      { side: "left", at: r.x, a0: r.y, a1: r.y + r.h },
      { side: "right", at: r.x + r.w, a0: r.y, a1: r.y + r.h },
    ];
    for (const e of edges) {
      const hz = e.side === "top" || e.side === "bottom";
      const cuts = doors
        .filter((d) => d.horizontal === hz && Math.abs(d.line - e.at) < WALL_T)
        .map((d) => [d.a - ROOM_LINE.doorGap, d.b + ROOM_LINE.doorGap] as [number, number])
        .sort((p, q) => p[0] - q[0]);
      const spans: [number, number][] = [];
      let cur = e.a0 + ROOM_LINE.inset;
      for (const [s, t] of cuts) {
        if (s > cur) spans.push([cur, Math.min(s, e.a1 - ROOM_LINE.inset)]);
        cur = Math.max(cur, t);
      }
      if (e.a1 - ROOM_LINE.inset > cur) spans.push([cur, e.a1 - ROOM_LINE.inset]);
      const sign = e.side === "top" || e.side === "left" ? 1 : -1;
      const n0 = e.at + sign * ROOM_LINE.inset;
      const n1 = n0 + sign * ROOM_LINE.width;
      const lo = Math.min(n0, n1);
      const hi = Math.max(n0, n1);
      for (const [s, t] of spans) if (t - s > 0.2) out.push({ room: id, box: hz ? [s, lo, t, hi] : [lo, s, hi, t] });
    }
  }
  return out;
}

export type TerraceSide = { side: Side; line: number; spans: [number, number][]; y0: number };

export function terraceRect(): Box | null {
  const r = house.rooms[TERRACE.room];
  return r ? [r.x - WALL_T / 2, r.y - WALL_T / 2, r.x + r.w + WALL_T / 2, r.y + r.h + WALL_T / 2] : null;
}

export function terraceSides(): TerraceSide[] {
  const t = terraceRect();
  if (!t) return [];
  const doors = doorInfos().filter((d) => d.room === TERRACE.room);
  const cut = (side: Side, a0: number, a1: number): [number, number][] => {
    const gaps = doors.filter((d) => d.side === side).map((d) => [d.a, d.b] as [number, number]).sort((p, q) => p[0] - q[0]);
    const out: [number, number][] = [];
    let cur = a0;
    for (const [a, b] of gaps) {
      if (a > cur) out.push([cur, a]);
      cur = Math.max(cur, b);
    }
    if (a1 > cur) out.push([cur, a1]);
    return out;
  };
  const shared = (side: Side) => {
    const r = house.rooms[TERRACE.room];
    const probe: Box = side === "left" ? [r.x - WALL_T - 0.4, r.y + 0.5, r.x - WALL_T - 0.2, r.y + r.h - 0.5] : side === "top" ? [r.x + 0.5, r.y - WALL_T - 0.4, r.x + r.w - 0.5, r.y - WALL_T - 0.2] : side === "right" ? [r.x + r.w + WALL_T + 0.2, r.y + 0.5, r.x + r.w + WALL_T + 0.4, r.y + r.h - 0.5] : [r.x + 0.5, r.y + r.h + WALL_T + 0.2, r.x + r.w - 0.5, r.y + r.h + WALL_T + 0.4];
    return Object.entries(house.rooms).some(([id, o]) => id !== TERRACE.room && overlaps(probe, [o.x, o.y, o.x + o.w, o.y + o.h]));
  };
  const e = WALL_T / 2;
  const sides: TerraceSide[] = [
    { side: "top", line: t[1], spans: cut("top", t[0] - e, t[2] + e), y0: TERRACE.curb },
    { side: "bottom", line: t[3], spans: cut("bottom", t[0] - e, t[2] + e), y0: TERRACE.curb },
    { side: "left", line: t[0], spans: cut("left", t[1] - e, t[3] + e), y0: TERRACE.curb },
    { side: "right", line: t[2], spans: cut("right", t[1] - e, t[3] + e), y0: TERRACE.curb },
  ];
  return sides.map((sd) => (shared(sd.side) ? { ...sd, y0: CUT_WALL_HEIGHT } : sd));
}

export function onTerraceGlass(b: Box): boolean {
  return terraceSides().some((sd) => {
    if (sd.y0 !== TERRACE.curb) return false;
    const hz = sd.side === "top" || sd.side === "bottom";
    const across = hz ? (b[1] + b[3]) / 2 : (b[0] + b[2]) / 2;
    const lo = hz ? b[0] : b[1];
    const hi = hz ? b[2] : b[3];
    const span = sd.spans.length ? [Math.min(...sd.spans.map((x) => x[0])), Math.max(...sd.spans.map((x) => x[1]))] : [0, 0];
    return Math.abs(across - sd.line) < WALL_T && lo >= span[0] - WALL_T - 1e-6 && hi <= span[1] + WALL_T + 1e-6;
  });
}

export type RoofPoint = [number, number, number];

export function roofLevels(): { eave: number; shoulder: number; crown: number } {
  return { eave: TERRACE.head, shoulder: TERRACE.head + TERRACE.rise * TERRACE.shoulder, crown: TERRACE.head + TERRACE.rise };
}

function roofAt(t: Box, u: number, v: number, y: number): RoofPoint {
  return [t[0] + ((u + 1) / 2) * (t[2] - t[0]), y, t[1] + ((v + 1) / 2) * (t[3] - t[1])];
}

export function roofFaces(t: Box): RoofPoint[][] {
  const L = roofLevels();
  const k = TERRACE.lantern;
  const out = (u: number, v: number) => roofAt(t, u, v, L.eave);
  const low = (u: number, v: number) => roofAt(t, u * k, v * k, L.shoulder);
  const high = (u: number, v: number) => roofAt(t, u * k, v * k, L.crown);
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const faces: RoofPoint[][] = [];
  corners.forEach(([u0, v0], i) => {
    const [u1, v1] = corners[(i + 1) % 4];
    faces.push([out(u0, v0), out(u1, v1), low(u1, v1), low(u0, v0)]);
    faces.push([low(u0, v0), low(u1, v1), high(u1, v1), high(u0, v0)]);
  });
  faces.push(corners.map(([u, v]) => high(u, v)));
  return faces;
}

function roofSurface(t: Box): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const f of roofFaces(t)) for (let k = 1; k < f.length - 1; k++) pos.push(...f[0], ...f[k + 1], ...f[k]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export function roofBeams(t: Box): [RoofPoint, RoofPoint][] {
  const L = roofLevels();
  const k = TERRACE.lantern;
  const lines: RoofPoint[][] = [];
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    lines.push([roofAt(t, u, v, L.eave), roofAt(t, u * k, v * k, L.shoulder), roofAt(t, u * k, v * k, L.crown)]);
  }
  for (const y of [L.shoulder, L.crown]) lines.push([roofAt(t, -k, -k, y), roofAt(t, k, -k, y), roofAt(t, k, k, y), roofAt(t, -k, k, y), roofAt(t, -k, -k, y)]);
  for (let n = 1; n <= TERRACE.ribs; n++) {
    const c = (n / (TERRACE.ribs + 1)) * 2 - 1;
    const m = c * k;
    lines.push([roofAt(t, -1, c, L.eave), roofAt(t, -k, m, L.shoulder), roofAt(t, -k, m, L.crown), roofAt(t, k, m, L.crown), roofAt(t, k, m, L.shoulder), roofAt(t, 1, c, L.eave)]);
    lines.push([roofAt(t, c, -1, L.eave), roofAt(t, m, -k, L.shoulder), roofAt(t, m, -k, L.crown), roofAt(t, m, k, L.crown), roofAt(t, m, k, L.shoulder), roofAt(t, c, 1, L.eave)]);
  }
  return lines.flatMap((l) => l.slice(1).map((p, i) => [l[i], p] as [RoofPoint, RoofPoint]));
}

function beam(a: RoofPoint, b: RoofPoint, w: number): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const len = from.distanceTo(to);
  const g = new THREE.BoxGeometry(w, w, len + w);
  const m = new THREE.Matrix4().lookAt(from, to, Math.abs(to.y - from.y) > len * 0.999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
  m.setPosition(from.clone().add(to).multiplyScalar(0.5));
  g.applyMatrix4(m);
  return g;
}

export function contactBoxes(): Box[] {
  const items = house.items.filter((i) => !NO_CONTACT.has(i.item) && !WALKABLE.has(i.item)).map((i) => i.box);
  const decor = house.obstacles.filter((o) => !PARTITIONS[o.name] && !NO_CONTACT.has(o.name)).map((o) => o.box);
  return [...items, ...decor];
}

export const SIDE_WALL_FILL = 0.5;

export function buildBuilding(options: { reducedMotion?: boolean; quality?: Quality } = {}): Building {
  const quality = options.quality ?? QUALITY;
  const group = new THREE.Group();
  group.name = "building";
  const wallMat = std(COLORS.wall, 0.82);
  const sideWallMat = std(COLORS.wall, 0.82, { emissive: new THREE.Color(COLORS.wall), emissiveIntensity: SIDE_WALL_FILL });
  const cutMat = std(COLORS.cut, 0.9);
  const seamMat = std(COLORS.panelSeam, 0.9);
  const baseMat = std(COLORS.base, 0.7);
  const stripMat = std(COLORS.strip, 0.4, { emissive: new THREE.Color(COLORS.strip), emissiveIntensity: GLOW.strip });
  const cutStripMat = std(COLORS.strip, 0.4, { emissive: new THREE.Color(COLORS.strip), emissiveIntensity: GLOW.cutStrip });
  const frameMat = std(COLORS.frame, 0.35, { metalness: 0.2 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: COLORS.glass, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false });
  const partGlass = new THREE.MeshPhysicalMaterial({ color: COLORS.partitionGlass, roughness: 0.15, metalness: 0, transparent: true, opacity: 0.42, depthWrite: false });
  const gapMat = std(COLORS.floorGap, 0.9);
  const tileMat = std(STRUCTURE.tile, 0.55, { envMapIntensity: 0.6 });
  const slabMat = std(COLORS.slab, 0.9);
  const hullMat = std(COLORS.hull, 0.55);
  const deckMat = std(COLORS.hullDeck, 0.7);
  const trimMat = std(COLORS.hullTrim, 0.6);
  const deckSeam = std(COLORS.hullSeam, 0.8);
  const hullLight = std(COLORS.hullLight, 0.4, { emissive: new THREE.Color(COLORS.hullLight), emissiveIntensity: GLOW.hull });
  const hullBase = std(COLORS.hullBase, 0.4, { emissive: new THREE.Color(COLORS.hullBase), emissiveIntensity: GLOW.hullBase });
  const thresholdMat = std(COLORS.threshold, 0.5);
  const lineMats = new Map<string, THREE.Material>();
  const accentLine = (room: string) => {
    let m = lineMats.get(room);
    if (!m) {
      const color = ROOM_ACCENT[room] ?? COLORS.strip;
      m = std(color, 0.4, { emissive: new THREE.Color(color), emissiveIntensity: GLOW.roomLine });
      lineMats.set(room, m);
    }
    return m;
  };

  const sconceMats = new Map<string, THREE.Material>();
  const sconceMat = (room: string) => {
    let m = sconceMats.get(room);
    if (!m) {
      const color = ROOM_ACCENT[room] ?? COLORS.strip;
      m = std(color, 0.4, { emissive: new THREE.Color(color), emissiveIntensity: SCONCE.glow });
      sconceMats.set(room, m);
    }
    return m;
  };

  const bounds = houseBounds();
  const hull = hullBox();
  const solid = new Collector();
  const tops = new Collector();
  const flat = new Collector();
  const glow = new Collector();
  const lamps: { x: number; z: number }[] = [];
  const clear = new Collector();

  const hw = hull[2] - hull[0];
  const hd = hull[3] - hull[1];
  const sunk = sunkenBoxes();
  const markX = (hull[0] + hull[2]) / 2;
  const midZ = (hull[1] + hull[3]) / 2;
  const cut = { at: [markX, midZ] as [number, number], boxes: sunk };
  // The hull stops where the deck plate starts (-0.07), so the walls of a sunken pit are not drawn twice on one plane.
  const hullGeo = roundedRect(hw, hd, 0.5, HULL_DEPTH - 0.07, cut);
  solid.add(hullMat, hullGeo, markX, -HULL_DEPTH, midZ);
  tops.add(deckMat, roundedRect(hw - 0.08, hd - 0.08, 0.46, 0.05, cut), markX, -0.07, midZ);
  // The slab starts where the deck plate stops (-0.02), so a sunken pit's walls are not drawn twice on one plane.
  for (const b of minusBoxes(bounds, sunk)) solid.box(slabMat, b, -0.02, -0.004);
  const R = HULL_DECK;
  const faceX = hull[2];
  const faceZ = hull[3];
  const runX: [number, number] = [hull[0] + R.corner, hull[2] - R.corner];
  const runZ: [number, number] = [hull[1] + R.corner, hull[3] - R.corner];
  glow.box(hullLight, [faceX - 0.004, runZ[0], faceX + R.proud, runZ[1]], R.light[0], R.light[1]);
  glow.box(hullLight, [runX[0], faceZ - 0.004, runX[1], faceZ + R.proud], R.light[0], R.light[1]);
  glow.box(hullBase, [faceX - 0.004, runZ[0], faceX + R.proud, runZ[1]], R.base[0], R.base[1]);
  // The front's base line stops at the brand plate's sides (it runs at the plate's foot), butting into the plate.
  for (const [a, b] of spansOutside(runX[0], runX[1], [[markX - HULL_MARK.plate / 2, markX + HULL_MARK.plate / 2]])) glow.box(hullBase, [a, faceZ - 0.004, b, faceZ + R.proud], R.base[0], R.base[1]);
  for (let z = runZ[0] + R.panel; z < runZ[1] - 0.2; z += R.panel) solid.box(trimMat, [faceX - 0.002, z - R.seam / 2, faceX + R.proud, z + R.seam / 2], R.base[1] + 0.03, R.light[0] - 0.03);
  for (let x = runX[0] + R.panel; x < runX[1] - 0.2; x += R.panel) {
    if (Math.abs(x - markX) < HULL_MARK.clear) continue;
    solid.box(trimMat, [x - R.seam / 2, faceZ - 0.002, x + R.seam / 2, faceZ + R.proud], R.base[1] + 0.03, R.light[0] - 0.03);
  }
  for (const b of [[faceX - 0.002, runZ[0], faceX + R.proud, runZ[1]], [runX[0], faceZ - 0.002, markX - HULL_MARK.clear, faceZ + R.proud], [markX + HULL_MARK.clear, faceZ - 0.002, runX[1], faceZ + R.proud]] as Box[]) solid.box(trimMat, b, R.mid - R.seam / 2, R.mid + R.seam / 2);
  const deckIn = 0.04;
  for (let z = runZ[0] + R.panel; z < runZ[1] - 0.2; z += R.panel) tops.box(deckSeam, [bounds[2] + deckIn, z - R.seam / 2, hull[2] - deckIn, z + R.seam / 2], -0.02, -0.017);
  for (let x = runX[0] + R.panel; x < runX[1] - 0.2; x += R.panel) tops.box(deckSeam, [x - R.seam / 2, bounds[3] + deckIn, x + R.seam / 2, hull[3] - deckIn], -0.02, -0.017);
  for (let z = hull[1] + deckIn; z < hull[3]; z += R.panel) tops.box(deckSeam, [hull[0] + deckIn, z - R.seam / 2, bounds[0] - deckIn, z + R.seam / 2], -0.02, -0.017);
  for (let x = hull[0] + deckIn + R.panel; x < hull[2]; x += R.panel) tops.box(deckSeam, [x - R.seam / 2, hull[1] + deckIn, x + R.seam / 2, bounds[1] - deckIn], -0.02, -0.017);
  glow.box(hullLight, [hull[2] - R.lip - 0.03, runZ[0], hull[2] - 0.03, runZ[1]], -0.02, -0.014);
  glow.box(hullLight, [runX[0], hull[3] - R.lip - 0.03, runX[1], hull[3] - 0.03], -0.02, -0.014);
  // The mark stands off the plate it is fixed to, and its layered facets off each other, by STANDOFF: the hull's face
  // is looked at straight on from across the station.
  const mark = new THREE.Mesh(markGeometry(HULL_MARK.height, 0, STANDOFF), new THREE.MeshBasicMaterial({ vertexColors: true }));
  mark.name = "glow.brand";
  mark.position.set(markX, HULL_MARK.y, hull[3] + HULL_MARK.proud + STANDOFF);
  group.add(mark);
  solid.bevel(frameMat, [markX - HULL_MARK.plate / 2, hull[3] - 0.004, markX + HULL_MARK.plate / 2, hull[3] + HULL_MARK.proud], HULL_MARK.y - HULL_MARK.height * 0.62, HULL_MARK.y + HULL_MARK.height * 0.62, 0.004);
  solid.box(trimMat, [hull[0] + 0.5, hull[3] - 0.002, hull[2] - 0.5, hull[3] + 0.006], -0.13, -0.115);
  solid.box(trimMat, [hull[2] - 0.002, hull[1] + 0.5, hull[2] + 0.006, hull[3] - 0.5], -0.13, -0.115);

  // The gap under the floor tiles, around the sunken floors, is one mesh: one plane per piece cost a draw call each in
  // every room that sees them (three in the living room, over its ROOM_DRAWS budget).
  const gap = new THREE.Mesh(
    mergeSafe(minusBoxes(bounds, sunk).map((b) => new THREE.PlaneGeometry(b[2] - b[0], b[3] - b[1]).rotateX(-Math.PI / 2).translate((b[0] + b[2]) / 2, -0.003, (b[1] + b[3]) / 2))),
    gapMat,
  );
  gap.name = "floor.gap";
  gap.receiveShadow = true;
  group.add(gap);

  const tiles: { x0: number; y0: number; x1: number; y1: number; color: string }[] = [];
  for (const r of floorRects()) for (const t of floorTiles(r)) tiles.push(t);
  const tileGeo = new THREE.BoxGeometry(1, 0.02, 1);
  tileGeo.translate(0, -0.01, 0);
  const tileMesh = new THREE.InstancedMesh(tileGeo, tileMat, tiles.length);
  tileMesh.name = "floor";
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  const gapW = 0.014;
  tiles.forEach((t, k) => {
    m4.compose(new THREE.Vector3((t.x0 + t.x1) / 2, 0, (t.y0 + t.y1) / 2), q, new THREE.Vector3(Math.max(t.x1 - t.x0 - gapW, 0.001), 1, Math.max(t.y1 - t.y0 - gapW, 0.001)));
    tileMesh.setMatrixAt(k, m4);
    tileMesh.setColorAt(k, c.set(t.color));
  });
  tileMesh.receiveShadow = true;
  group.add(tileMesh);

  for (const d of doorInfos()) {
    const t = WALL_T / 2 + 0.02;
    const plate: Box = d.horizontal ? [d.a, d.line - t, d.b, d.line + t] : [d.line - t, d.a, d.line + t, d.b];
    // The plate stops 2 mm short of the jambs, so its ends never lie on a door leaf's edge.
    const inset: Box = d.horizontal ? [plate[0] + 0.002, plate[1], plate[2] - 0.002, plate[3]] : [plate[0], plate[1] + 0.002, plate[2], plate[3] - 0.002];
    flat.box(thresholdMat, inset, -0.004, 0.004);
  }
  for (const line of roomLines()) glow.box(accentLine(line.room), line.box, 0.0, ROOM_LINE.height);

  const pieces = wallPieces();
  const terraceGlass = new THREE.MeshPhysicalMaterial({ color: COLORS.glass, roughness: 0.04, metalness: 0, transparent: true, opacity: TERRACE.glass, depthWrite: false });
  const domeGlass = new THREE.MeshPhysicalMaterial({ color: COLORS.glass, roughness: 0.04, metalness: 0, transparent: true, opacity: TERRACE.dome, depthWrite: false, side: THREE.DoubleSide });
  const shell = terraceRect();
  const shellFrame = std(COLORS.glassFrame, 0.3, { metalness: 0.35 });
  if (shell) {
    for (const sd of terraceSides()) {
      const hz = sd.side === "top" || sd.side === "bottom";
      const half = WALL_T / 2;
      const band = (a: number, b: number, w: number): Box => (hz ? [a, sd.line - w, b, sd.line + w] : [sd.line - w, a, sd.line + w, b]);
      for (const [a, b] of sd.spans) {
        if (b - a < 0.05) continue;
        // Every run of the terrace's shell stops 3 mm short of the walls it meets, so no end of it lies on a wall's end.
        const ia = a + 0.003;
        const ib = b - 0.003;
        if (sd.y0 === TERRACE.curb) {
          solid.box(wallMat, band(ia, ib, half), 0, TERRACE.curb);
          tops.box(cutMat, band(ia + 0.001, ib - 0.001, half), TERRACE.curb, TERRACE.curb + 0.0015);
          glow.box(cutStripMat, band(a + 0.04, b - 0.04, TERRACE.strip / 2), TERRACE.curb + 0.0015, TERRACE.curb + 0.004);
        }
        // The glass stops 2 mm under the head rail's top, inside the rail, and a little shorter than the rails at its ends.
        clear.box(terraceGlass, band(ia + 0.002, ib - 0.002, 0.008), sd.y0, TERRACE.head - 0.002);
        tops.box(shellFrame, band(ia, ib, TERRACE.rail / 2), TERRACE.head - TERRACE.rail, TERRACE.head);
        solid.box(shellFrame, band(ia, ib, TERRACE.rail / 2), sd.y0, sd.y0 + TERRACE.rail);
        const n = Math.max(1, Math.round((b - a) / TERRACE.bay));
        for (let k = 0; k <= n; k++) {
          const at = a + ((b - a) * k) / n;
          const p = TERRACE.post / 2;
          solid.box(shellFrame, hz ? [at - p, sd.line - p, at + p, sd.line + p] : [sd.line - p, at - p, sd.line + p, at + p], sd.y0, TERRACE.head);
        }
      }
    }
    clear.add(domeGlass, roofSurface(shell), 0, 0, 0);
    for (const [a, b] of roofBeams(shell)) tops.add(shellFrame, beam(a, b, TERRACE.rib * 2), 0, 0, 0);
  }
  const greenhouse = house.rooms[GREENHOUSE_ROOM];
  const ready = greenhouse ? import("./greenhouse").then((m) => void group.add(m.greenhouseShell(greenhouse))) : Promise.resolve();
  const fulls = pieces.filter((q) => q.height === "full" && !q.glass);
  for (const p of pieces) {
    if (shell && onTerraceGlass(p.box)) continue;
    if (p.kind === "glass-partition") {
      const along = horizontal(p.box);
      const grow = 0.018;
      const outer: Box = along ? [p.box[0], p.box[1] - grow, p.box[2], p.box[3] + grow] : [p.box[0] - grow, p.box[1], p.box[2] + grow, p.box[3]];
      const pane: Box = along ? [p.box[0] + 0.05, p.box[1], p.box[2] - 0.05, p.box[3]] : [p.box[0], p.box[1] + 0.05, p.box[2], p.box[3] - 0.05];
      clear.box(partGlass, pane, 0.06, p.y1 - 0.04);
      solid.box(wallMat, outer, 0, 0.06);
      tops.box(wallMat, outer, p.y1 - 0.04, p.y1 + 0.012);
      const ends: Box[] = along
        ? [[p.box[0], outer[1], p.box[0] + 0.05, outer[3]], [p.box[2] - 0.05, outer[1], p.box[2], outer[3]]]
        : [[outer[0], p.box[1], outer[2], p.box[1] + 0.05], [outer[0], p.box[3] - 0.05, outer[2], p.box[3]]];
      for (const e of ends) solid.box(wallMat, e, 0.06, p.y1 - 0.04);
      const len = along ? p.box[2] - p.box[0] : p.box[3] - p.box[1];
      if (len > 0.3) {
        const line = along ? new THREE.PlaneGeometry(len - 0.08, CUT_STRIP_W) : new THREE.PlaneGeometry(CUT_STRIP_W, len - 0.08);
        glow.add(cutStripMat, line.rotateX(-Math.PI / 2), (p.box[0] + p.box[2]) / 2, p.y1 + 0.014, (p.box[1] + p.box[3]) / 2);
      }
      continue;
    }
    if (p.glass) {
      clear.box(glassMat, p.box, p.y0, p.y1);
      tops.box(frameMat, p.box, p.y1, p.y1 + 0.008);
      continue;
    }
    const along = horizontal(p.box);
    const full = p.height === "full";
    const mat = full && !along ? sideWallMat : wallMat;
    // A low wall that runs into a full-height wall stops at its face instead of sharing its end faces inside it. Where a
    // full front wall (along x, plain) and a full side wall (along z, self-lit) meet in an L, both would run to the outer
    // corner through one WALL_T square, each one's end face lying on the other's outer face, two materials on one plane
    // flickering up the corner: the square is cut out of both and mitred below.
    const into = fulls.map((f) => (!full || (horizontal(f.box) !== along && f.y0 === p.y0 && f.y1 === p.y1)) && clip(f.box, p.box)).filter(Boolean) as Box[];
    // A wall's own top stops 2 mm under its cap, which covers it: two walls meeting at a corner, or a piece of furniture
    // as tall as a low wall, never share a plane with it.
    const top = p.y1 === (full ? FULL_WALL_HEIGHT : CUT_WALL_HEIGHT);
    const y1 = top ? p.y1 - (full && !along ? 0.003 : 0.002) : p.y1;
    for (const b of into.length ? minusBoxes(p.box, into) : [p.box]) solid.box(mat, b, p.y0, y1);
    // The mitre: the square split on its diagonal from the outer corner (o) to the inner one (n), this wall taking the
    // half that carries its outer face, so each outer face is one material up to the edge and no two faces share a plane.
    // The shape's y is -z: turned up, it stands on the plan triangle.
    if (full)
      for (const q of into) {
        // s: this wall starts at the square; o: its outer face is the square's low side across it.
        const s = p.box[along ? 0 : 1] === q[along ? 0 : 1];
        const o = p.outer === (along ? "top" : "left");
        const [ox, nx] = (along ? s : o) ? [q[0], q[2]] : [q[2], q[0]];
        const [oz, nz] = (along ? o : s) ? [q[1], q[3]] : [q[3], q[1]];
        const tri = [ox, oz, nx, nz, along ? nx : ox, along ? oz : nz];
        solid.add(mat, new THREE.ExtrudeGeometry(new THREE.Shape([0, 2, 4].map((k) => new THREE.Vector2(tri[k], -tri[k + 1]))), { depth: y1 - p.y0, bevelEnabled: false }).rotateX(-Math.PI / 2), 0, p.y0, 0);
      }
    if (top) tops.add(cutMat, new THREE.PlaneGeometry(p.box[2] - p.box[0], p.box[3] - p.box[1]).rotateX(-Math.PI / 2), (p.box[0] + p.box[2]) / 2, p.y1 + 0.0015, (p.box[1] + p.box[3]) / 2);
    if (top && !full) {
      const len = along ? p.box[2] - p.box[0] : p.box[3] - p.box[1];
      if (len > 0.3) {
        const line = along ? new THREE.PlaneGeometry(len - 0.08, CUT_STRIP_W) : new THREE.PlaneGeometry(CUT_STRIP_W, len - 0.08);
        glow.add(cutStripMat, line.rotateX(-Math.PI / 2), (p.box[0] + p.box[2]) / 2, p.y1 + 0.003, (p.box[1] + p.box[3]) / 2);
      }
    }
  }

  const fullWalls = uniqueWalls().filter((w) => w.height === "full");
  for (const wall of fullWalls) {
    const along = horizontal(wall.box);
    const skin = along ? wallMat : sideWallMat;
    const face = along ? wall.box[3] : wall.box[2];
    const a0 = along ? wall.box[0] : wall.box[1];
    const a1 = along ? wall.box[2] : wall.box[3];
    const s0 = Math.max(a0, 0);
    const s1 = Math.min(a1, along ? INNER[2] : INNER[3]);
    if (s1 - s0 < 0.2) continue;
    const open = house.windows.filter((o) => o.side === wall.outer && o.b > s0 && o.a < s1);
    // A glass wall's opening runs from the floor to GLASS_WALL_HEAD: a strip that would cross it lower than that stops
    // at its sides, so its back never lies on the glass wall's frame in the opening.
    const glassCuts = open.filter((o) => isGlassWall(o.side, o.a, o.b)).map((o): [number, number] => [o.a, o.b]);
    const strip = (a: number, b: number, y0: number, y1: number, t: number, m: THREE.Material, target: Collector = solid) => {
      // A side wall's strips start and stop clear of the front wall's strips where the two meet in a corner.
      if (!along) {
        if (a <= s0 + 1e-6 && s0 <= 1e-6) a += t + 0.001;
        if (b >= s1 - 1e-6 && s1 >= INNER[3] - 1e-6) b -= t + 0.001;
        if (b - a <= 0) return;
      }
      for (const [p, q] of y0 < GLASS_WALL_HEAD ? spansOutside(a, b, glassCuts) : [[a, b] as [number, number]]) {
        const bx: Box = along ? [p, face, q, face + t] : [face, p, face + t, q];
        target.box(m, bx, y0, y1);
      }
    };
    const inOpen = (a: number) => open.some((o) => a > o.a - 0.06 && a < o.b + 0.06);
    const segs: [number, number][] = [];
    let cur = s0;
    for (const o of [...open].sort((p, r) => p.a - r.a)) {
      const glassWall = isGlassWall(o.side, o.a, o.b);
      if (glassWall) {
        if (o.a > cur) segs.push([cur, o.a]);
        cur = Math.max(cur, o.b);
      }
    }
    if (s1 > cur) segs.push([cur, s1]);
    // The skirting butts into every wall or partition that stands against the wall's face (it stops at that wall's face,
    // pressed flat against it), and stops 1 mm short of wherever else it ends away from a corner of the house (an
    // opening, the end of the wall piece).
    const lim = along ? INNER[2] : INNER[3];
    const foot: Box = along ? [a0, face, a1, face + 0.02] : [face, a0, face + 0.02, a1];
    const butts = [...uniqueWalls().map((w) => w.box), ...house.obstacles.filter((o) => PARTITIONS[o.name]).map((o) => o.box)]
      .filter((q) => q[0] < foot[2] && q[2] > foot[0] && q[1] < foot[3] && q[3] > foot[1])
      .map((q): [number, number] => (along ? [q[0], q[2]] : [q[1], q[3]]));
    const butted = (u: number) => butts.some(([p, q]) => Math.abs(u - p) < 1e-6 || Math.abs(u - q) < 1e-6);
    for (const [a, b] of segs) for (const [p, q] of spansOutside(a, b, butts)) strip(p > 1e-6 && !butted(p) ? p + 0.001 : p, q < lim - 1e-6 && !butted(q) ? q - 0.001 : q, 0, 0.08, 0.02, baseMat);
    strip(s0 + 0.05, s1 - 0.05, FULL_WALL_HEIGHT - 0.24, FULL_WALL_HEIGHT - 0.215, 0.02, stripMat, glow);
    const panel = (a: number, b: number, y0: number, y1: number) => {
      if (b - a < 0.12 || y1 - y0 < 0.08) return;
      const bx: Box = along ? [a, face, b, face + PANELS.depth] : [face, a, face + PANELS.depth, b];
      solid.bevel(skin, bx, y0, y1, 0.006);
    };
    const R = PANELS.reveal / 2;
    strip(s0, s1, PANELS.top + R, PANELS.top + R + 0.004, 0.004, seamMat);
    strip(s0, s1, PANELS.crown, PANELS.crown + 0.035, 0.026, skin);
    strip(s0, s1, PANELS.crown - 0.006, PANELS.crown, 0.012, seamMat);
    const edges = [s0];
    for (let a = Math.ceil((s0 + 0.3) / PANELS.bay) * PANELS.bay; a < s1 - 0.3; a += PANELS.bay) edges.push(a);
    edges.push(s1);
    const sconceAt: number[] = [];
    for (let k = 0; k + 1 < edges.length; k++) {
      const a = edges[k] + R;
      const b = edges[k + 1] - R;
      const hit = open.filter((o) => o.b > a - 0.05 && o.a < b + 0.05);
      if (k > 0 && !inOpen(edges[k])) strip(edges[k] - 0.006, edges[k] + 0.006, PANELS.base, PANELS.top, 0.004, seamMat);
      if (!hit.length) {
        panel(a, b, PANELS.base + R, PANELS.dado - R);
        panel(a, b, PANELS.dado + R, PANELS.top - R);
        strip(a, b, PANELS.dado - 0.005, PANELS.dado + 0.005, 0.004, seamMat);
        if (k % SCONCE.every === 1) sconceAt.push((a + b) / 2);
        continue;
      }
      let cur = a;
      for (const o of hit.sort((p, q) => p.a - q.a)) {
        const oa = Math.max(o.a - 0.06, a);
        const ob = Math.min(o.b + 0.06, b);
        if (isGlassWall(o.side, o.a, o.b)) {
          if (oa - cur > 0.12) {
            panel(cur, oa, PANELS.base + R, PANELS.dado - R);
            panel(cur, oa, PANELS.dado + R, PANELS.top - R);
          }
        } else {
          if (oa - cur > 0.12) {
            panel(cur, oa, PANELS.base + R, PANELS.dado - R);
            panel(cur, oa, PANELS.dado + R, PANELS.top - R);
          }
          panel(oa, ob, PANELS.base + R, WINDOW_SILL - 0.08);
          panel(oa, ob, WINDOW_HEAD + 0.05, PANELS.top - R);
        }
        cur = ob;
      }
      if (b - cur > 0.12) {
        panel(cur, b, PANELS.base + R, PANELS.dado - R);
        panel(cur, b, PANELS.dado + R, PANELS.top - R);
      }
    }
    for (const a of sconceAt) {
      const at = along ? { x: a, y: face + 0.3 } : { x: face + 0.3, y: a };
      const room = roomOf(at.x, at.y);
      if (room === "koridor" && !ROOM_ACCENT.koridor) continue;
      const near = house.items.some((i) => (along ? i.box[1] < face + SCONCE.clear && i.box[0] < a + 0.3 && i.box[2] > a - 0.3 : i.box[0] < face + SCONCE.clear && i.box[1] < a + 0.3 && i.box[3] > a - 0.3));
      if (near) continue;
      const d = PANELS.depth;
      const housing: Box = along ? [a - SCONCE.w, face + d, a + SCONCE.w, face + d + SCONCE.depth] : [face + d, a - SCONCE.w, face + d + SCONCE.depth, a + SCONCE.w];
      solid.bevel(frameMat, housing, SCONCE.y, SCONCE.y + SCONCE.h, 0.008);
      // The lens stands STANDOFF out of the housing's face.
      const lens: Box = along ? [a - SCONCE.w * 0.45, face + d + SCONCE.depth, a + SCONCE.w * 0.45, face + d + SCONCE.depth + STANDOFF] : [face + d + SCONCE.depth, a - SCONCE.w * 0.45, face + d + SCONCE.depth + STANDOFF, a + SCONCE.w * 0.45];
      glow.box(sconceMat(room), lens, SCONCE.y + 0.03, SCONCE.y + SCONCE.h - 0.03);
      lamps.push({ x: at.x, z: at.y });
    }
    const mid3 = along ? (wall.box[1] + wall.box[3]) / 2 : (wall.box[0] + wall.box[2]) / 2;
    for (const o of open) {
      if (isGlassWall(o.side, o.a, o.b)) continue;
      const from = Math.max(o.a, a0);
      const to = Math.min(o.b, a1);
      const len = to - from;
      const fr = (s: number, e: number, y0: number, y1: number) => {
        const bx: Box = along ? [s, mid3 - 0.035 + 0.02, e, mid3 + 0.035 + 0.02] : [mid3 - 0.035 + 0.02, s, mid3 + 0.035 + 0.02, e];
        solid.box(frameMat, bx, y0, y1);
      };
      const ft = 0.05;
      fr(from, to, WINDOW_SILL, WINDOW_SILL + ft);
      fr(from, to, WINDOW_HEAD - ft, WINDOW_HEAD);
      fr(from, from + ft, WINDOW_SILL, WINDOW_HEAD);
      fr(to - ft, to, WINDOW_SILL, WINDOW_HEAD);
      const panes = Math.max(2, Math.round(len / 1.6));
      for (let k = 1; k < panes; k++) fr(from + (len * k) / panes - 0.018, from + (len * k) / panes + 0.018, WINDOW_SILL, WINDOW_HEAD);
      strip(from - 0.05, to + 0.05, WINDOW_SILL - 0.03, WINDOW_SILL, 0.16, frameMat);
      const lip: Box = along ? [from - 0.02, face + WINDOW_GLOW.lip[0], to + 0.02, face + WINDOW_GLOW.lip[1]] : [face + WINDOW_GLOW.lip[0], from - 0.02, face + WINDOW_GLOW.lip[1], to + 0.02];
      glow.box(stripMat, lip, WINDOW_SILL - WINDOW_GLOW.sink, WINDOW_SILL + WINDOW_GLOW.rise);
      const soffit: Box = along ? [from, face + WINDOW_GLOW.inset, to, face + PANELS.depth - WINDOW_GLOW.inset] : [face + WINDOW_GLOW.inset, from, face + PANELS.depth - WINDOW_GLOW.inset, to];
      glow.box(stripMat, soffit, WINDOW_HEAD + WINDOW_GLOW.head[0], WINDOW_HEAD + WINDOW_GLOW.head[1]);
      const pane = new THREE.PlaneGeometry(len, WINDOW_HEAD - WINDOW_SILL);
      if (!along) pane.rotateY(Math.PI / 2);
      clear.add(glassMat, pane, along ? (from + to) / 2 : mid3, (WINDOW_SILL + WINDOW_HEAD) / 2, along ? mid3 : (from + to) / 2);
    }
  }

  const space = buildSpace(skyOpenings(), WALL_T, options.reducedMotion ?? false);
  group.add(space.group);
  const exterior = buildExterior(options.reducedMotion ?? false);
  group.add(exterior.group);

  const x0 = Math.min(...typewriters.map((t) => t.box[0])) - 0.3;
  const x1 = Math.max(...typewriters.map((t) => t.box[2])) + 0.3;
  const ty0 = Math.min(...typewriters.map((t) => t.box[1])) - 0.1;
  const ty1 = Math.max(...typewriters.map((t) => t.stand.y)) + 0.75;
  const rugs: Rug[] = [...RUGS, { box: [x0, ty0, x1, ty1], color: RUG_TONES.typing.color, inner: RUG_TONES.typing.inner, radius: 0.22, kind: "rug" }];
  const rugMats = new Map<string, THREE.Material>();
  const rugMat = (color: string, glowing = false) => {
    const key = `${color}|${glowing}`;
    let m = rugMats.get(key);
    if (!m) {
      m = glowing ? std(color, 0.4, { emissive: new THREE.Color(color), emissiveIntensity: GLOW.platform }) : std(color, 0.95);
      rugMats.set(key, m);
    }
    return m;
  };
  for (const r of rugs) {
    const w = r.box[2] - r.box[0];
    const d = r.box[3] - r.box[1];
    const cx = (r.box[0] + r.box[2]) / 2;
    const cz = (r.box[1] + r.box[3]) / 2;
    if (r.kind === "mark") {
      flat.box(rugMat(r.color), r.box, RUG_STYLE.base, RUG_STYLE.inner);
      continue;
    }
    if (r.kind === "platform") {
      flat.add(rugMat(r.color), roundedRect(w, d, r.radius, 0.012), cx, 0.0, cz);
      flat.add(rugMat(r.inner, true), roundedRect(w - 0.1, d - 0.1, r.radius - 0.05, 0.003), cx, 0.012, cz);
      flat.add(rugMat(r.color), roundedRect(w - 0.16, d - 0.16, r.radius - 0.08, 0.004), cx, 0.0125, cz);
      continue;
    }
    const rr = Math.min(r.radius, RUG_STYLE.radius);
    flat.add(rugMat(r.color), roundedRect(w, d, rr, RUG_STYLE.t), cx, RUG_STYLE.base, cz);
    flat.add(rugMat(r.inner), roundedRect(w - 0.26, d - 0.26, rr * 0.6, RUG_STYLE.t), cx, RUG_STYLE.inner, cz);
    const room = roomOf(cx, cz);
    if (r.kind === "rug") {
      const iw = w - RUG_STYLE.inlayInset * 2;
      const id = d - RUG_STYLE.inlayInset * 2;
      const t = RUG_STYLE.inlay;
      const line = rugMat(ROOM_ACCENT[room] ?? COLORS.strip);
      flat.box(line, [cx - iw / 2, cz - id / 2, cx + iw / 2, cz - id / 2 + t], 0.0062, 0.0072);
      flat.box(line, [cx - iw / 2, cz + id / 2 - t, cx + iw / 2, cz + id / 2], 0.0062, 0.0072);
      flat.box(line, [cx - iw / 2, cz - id / 2 + t, cx - iw / 2 + t, cz + id / 2 - t], 0.0062, 0.0072);
      flat.box(line, [cx + iw / 2 - t, cz - id / 2 + t, cx + iw / 2, cz + id / 2 - t], 0.0062, 0.0072);
    }
  }

  const preset = QUALITY_PRESETS[quality];
  if (preset.wallAo) group.add(wallOcclusion(pieces.filter((p) => !p.glass && p.y0 === 0).map((p) => p.box)));
  if (preset.contact) group.add(contactShadows(contactBoxes()));

  for (const m of [...solid.meshes("wall"), ...tops.meshes("wall.top", false), ...flat.meshes("rug", false), ...glow.meshes("glow.strip", false), ...clear.meshes("glass", false)]) {
    if (m.material === glassMat || m.material === partGlass || m.material === terraceGlass || m.material === domeGlass) m.renderOrder = 3;
    group.add(m);
  }

  const doorMat = std(COLORS.door, 0.45);
  const infos = doorInfos();
  const leaves = doorLeaves();
  const open = infos.map(() => 0);
  const swung = new Set<number>();
  const reach = leaves.map((l) => new THREE.Box3(new THREE.Vector3(l.closed[0] - l.travel, 0, l.closed[1] - l.travel), new THREE.Vector3(l.closed[2] + l.travel, CUT_WALL_HEIGHT, l.closed[3] + l.travel)));
  let ticked = false;
  let clock = NaN;
  let lit: { windows: THREE.Box3[]; outside: THREE.Box3[] } | null = null;
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const white = new Float32Array(unit.attributes.position.count * 3).fill(1);
  const tinted = unit.clone();
  tinted.setAttribute("color", new THREE.BufferAttribute(white, 3));
  const lineProto = std(COLORS.doorStrip, 0.4, { emissive: new THREE.Color(COLORS.doorStrip), emissiveIntensity: GLOW.door });
  const panels = new THREE.InstancedMesh(unit, doorMat, leaves.length);
  panels.name = "door.leaf";
  panels.castShadow = panels.receiveShadow = true;
  const glassy = leaves.map((l) => GLASS_DOORS.has(infos[l.door].room));
  const panes = new THREE.InstancedMesh(unit, terraceGlass, Math.max(1, glassy.filter(Boolean).length));
  panes.name = "door.glass";
  panes.renderOrder = 3;
  panes.count = glassy.filter(Boolean).length;
  const paneOf = leaves.map((_, k) => glassy.slice(0, k).filter(Boolean).length);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const lines = new THREE.InstancedMesh(tinted, materialClass(lineProto) ?? lineProto, leaves.length * 2);
  lines.name = "door.line";
  const leafSize = leaves.map((l) => ({ w: l.closed[2] - l.closed[0], d: l.closed[3] - l.closed[1] }));
  const tint = new THREE.Color();
  leaves.forEach((l, k) => lines.setColorAt(k * 2, tint.set(ROOM_ACCENT[infos[l.door].room] ?? COLORS.doorStrip)));
  leaves.forEach((l, k) => lines.setColorAt(k * 2 + 1, tint.set(ROOM_ACCENT[infos[l.door].room] ?? COLORS.doorStrip)));
  group.add(panels, lines, panes);
  const mtx = new THREE.Matrix4();
  const rot = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  // The leaves' height: the cut height in the top-down view, door height in first person (setSolid).
  let H = CUT_WALL_HEIGHT - 0.03;
  let solidDoors = false;
  let dress: DoorDress | null = null;

  const place = () => {
    leaves.forEach((l, k) => {
      const shift = l.dir * l.travel * smoothstep(open[l.door]) * 0.98;
      const cx = (l.closed[0] + l.closed[2]) / 2;
      const cz = (l.closed[1] + l.closed[3]) / 2;
      const hz = infos[l.door].horizontal;
      const x = cx + (hz ? shift : 0);
      const z = cz + (hz ? 0 : shift);
      const { w, d } = leafSize[k];
      const along = w > d;
      if (glassy[k]) {
        const G = TERRACE.head - TERRACE.rail;
        panels.setMatrixAt(k, hidden);
        panes.setMatrixAt(paneOf[k], mtx.compose(pos.set(x, G / 2, z), rot, scl.set(w, G, d)));
        lines.setMatrixAt(k * 2, mtx.compose(pos.set(x, G * 0.5, z), rot, scl.set(along ? w - 0.06 : w + 0.004, 0.012, along ? d + 0.004 : d - 0.06)));
        lines.setMatrixAt(k * 2 + 1, mtx.compose(pos.set(x, G * 0.5 - 0.11, z), rot, scl.set(along ? w - 0.06 : w + 0.004, 0.004, along ? d + 0.004 : d - 0.06)));
        return;
      }
      panels.setMatrixAt(k, mtx.compose(pos.set(x, H / 2, z), rot, scl.set(w, H, d)));
      dress?.place(k, x, z, along, solidDoors);
      lines.setMatrixAt(k * 2, mtx.compose(pos.set(x, H + 0.03 - 0.09, z), rot, scl.set(along ? w - 0.06 : w + 0.004, 0.012, along ? d + 0.004 : d - 0.06)));
      lines.setMatrixAt(k * 2 + 1, mtx.compose(pos.set(x, H + 0.03 - 0.2, z), rot, scl.set(along ? w - 0.06 : w + 0.004, 0.004, along ? d + 0.004 : d - 0.06)));
    });
    panels.instanceMatrix.needsUpdate = true;
    panes.instanceMatrix.needsUpdate = true;
    lines.instanceMatrix.needsUpdate = true;
    dress?.placed();
    panels.computeBoundingSphere();
    panes.computeBoundingSphere();
    lines.computeBoundingSphere();
  };
  place();

  return {
    group,
    space,
    exterior,
    lamps,
    fill: keepClass(materialClass(sideWallMat) ?? sideWallMat),
    ready,
    setSolid(on) {
      H = (on ? FIRST_PERSON_DOOR_HEAD : CUT_WALL_HEIGHT) - 0.03;
      solidDoors = on;
      dress?.solid(on);
      place();
    },
    dressDoors(make) {
      if (dress) return;
      dress = make(leaves.map((l, k) => ({ room: infos[l.door].room, width: Math.max(leafSize[k].w, leafSize[k].d), dir: l.dir, glass: glassy[k] })), panels, doorMat);
      group.add(dress.mesh);
      dress.solid(solidDoors);
      place();
    },
    update(time, dt, actors) {
      ticked = time !== clock;
      clock = time;
      space.update(time);
      exterior.update(time);
      swung.clear();
      infos.forEach((d, k) => {
        const target = doorOpenTarget(d, actors);
        const was = open[k];
        open[k] += (target - open[k]) * Math.min(1, dt * DOOR_RATE);
        if (Math.abs(target - open[k]) < 1e-3) open[k] = target;
        if (open[k] !== was) swung.add(k);
      });
      place();
    },
    doorOpen: () => [...open],
    moving(seen) {
      if (leaves.some((l, k) => swung.has(l.door) && seen(reach[k]))) return true;
      if (!ticked) return false;
      if (!lit) group.updateMatrixWorld();
      lit ??= { windows: space.windows().map((b) => b.clone().applyMatrix4(space.group.matrixWorld)), outside: [new THREE.Box3().setFromObject(exterior.dish), ...exterior.parts.filter((p) => p.name === "beacon").map((p) => p.box.clone().applyMatrix4(exterior.group.matrixWorld))] };
      const shown = (o: THREE.Object3D) => {
        for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
        return true;
      };
      if (shown(space.sky) && lit.windows.some(seen)) return true;
      return shown(exterior.group) && lit.outside.some(seen);
    },
  };
}

function smoothstep(t: number): number {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
}

function shade(hex: string, amount: number): string {
  const col = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  col.getHSL(hsl);
  col.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amount)));
  return `#${col.getHexString()}`;
}

function hash2(i: number, j: number): number {
  const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function floorTiles(r: FloorRect): { x0: number; y0: number; x1: number; y1: number; color: string }[] {
  const out: { x0: number; y0: number; x1: number; y1: number; color: string }[] = [];
  const [ox, oy] = r.origin;
  const p = r.pattern;
  const sunk = sunkenBoxes();
  const push = (x0: number, y0: number, x1: number, y1: number, color: string) => {
    const a = Math.max(x0, r.box[0]);
    const b = Math.max(y0, r.box[1]);
    const c = Math.min(x1, r.box[2]);
    const d = Math.min(y1, r.box[3]);
    if (sunk.some((h) => a >= h[0] - 1e-6 && c <= h[2] + 1e-6 && b >= h[1] - 1e-6 && d <= h[3] + 1e-6)) return;
    if (c - a > 0.02 && d - b > 0.02) out.push({ x0: a, y0: b, x1: c, y1: d, color });
  };
  const i0 = Math.floor((r.box[0] - ox) / p.size + 1e-6);
  const j0 = Math.floor((r.box[1] - oy) / p.size + 1e-6);
  if (p.kind === "plank") {
    const len = p.length ?? p.size * 6;
    for (let j = j0; oy + j * p.size < r.box[3] - 1e-6; j++) {
      const shift = ((j * 3) % 5) * (len / 5);
      for (let i = Math.floor((r.box[0] - ox - shift) / len) - 1; ox + shift + i * len < r.box[2] - 1e-6; i++) {
        const x0 = ox + shift + i * len;
        push(x0, oy + j * p.size, x0 + len, oy + (j + 1) * p.size, shade(r.color, ((hash2(i, j) - 0.5) * 2 * (p.vary ?? 0.02))));
      }
    }
    return out;
  }
  for (let j = j0; oy + j * p.size < r.box[3] - 1e-6; j++)
    for (let i = i0; ox + i * p.size < r.box[2] - 1e-6; i++) {
      const x0 = ox + i * p.size;
      const y0 = oy + j * p.size;
      if (p.kind === "weave") {
        const h = p.size / 2;
        const flip = (i + j) % 2 === 0;
        const tone = (k: number) => shade(r.color, (flip ? FLOOR_CHECKER * 1.1 : 0) + (hash2(i * 2 + k, j) - 0.5) * (p.vary ?? 0.02));
        if (flip) {
          push(x0, y0, x0 + p.size, y0 + h, tone(0));
          push(x0, y0 + h, x0 + p.size, y0 + p.size, tone(1));
        } else {
          push(x0, y0, x0 + h, y0 + p.size, tone(0));
          push(x0 + h, y0, x0 + p.size, y0 + p.size, tone(1));
        }
        continue;
      }
      push(x0, y0, x0 + p.size, y0 + p.size, (i + j) % 2 ? r.color : shade(r.color, FLOOR_CHECKER));
    }
  return out;
}
