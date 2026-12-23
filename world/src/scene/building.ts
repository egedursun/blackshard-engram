import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DOOR_SIDE, house, houseBounds, overlaps, type Box, type HouseWall, type Side } from "../house";
import { PARTITIONS } from "../items/catalog";
import { WINDOW_HEAD, WINDOW_SILL, typewriters, type Point } from "../layout";
import { LEDGE, buildExterior, type Exterior } from "./exterior";
import { buildSpace, type Opening, type Space } from "./space";
import { contactShadows, wallOcclusion } from "./shading";
import { FLOORS, FLOOR_CHECKER, GLOW, QUALITY, QUALITY_PRESETS, ROOM_ACCENT, ROOM_LINE, RUG_TONES, STRUCTURE, type Quality } from "./theme";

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
export const NO_CONTACT = new Set(["glass_wall"]);

export const INNER: Box = [0, 0, 45.74, 31.32];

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
};

export type Rug = { box: Box; color: string; inner: string; radius: number; kind: "rug" | "platform" | "runner" };

export const RUGS: Rug[] = [
  { box: [1.7, 2.05, 3.9, 6.15], color: RUG_TONES.library.color, inner: RUG_TONES.library.inner, radius: 0.2, kind: "rug" },
  { box: [8.1, 2.05, 10.3, 6.15], color: RUG_TONES.library.color, inner: RUG_TONES.library.inner, radius: 0.2, kind: "rug" },
  { box: [0.9, 13.75, 5.0, 17.15], color: RUG_TONES.salon.color, inner: RUG_TONES.salon.inner, radius: 0.25, kind: "rug" },
  { box: [2.75, 27.9, 5.35, 29.95], color: RUG_TONES.bedroom.color, inner: RUG_TONES.bedroom.inner, radius: 0.22, kind: "rug" },
  { box: [20.38, 28.2, 22.28, 30.3], color: RUG_TONES.meeting.color, inner: RUG_TONES.meeting.inner, radius: 0.12, kind: "rug" },
  { box: [23.88, 28.2, 25.78, 30.3], color: RUG_TONES.meeting.color, inner: RUG_TONES.meeting.inner, radius: 0.12, kind: "rug" },
  { box: [27.38, 28.2, 29.28, 30.3], color: RUG_TONES.meeting.color, inner: RUG_TONES.meeting.inner, radius: 0.12, kind: "rug" },
  { box: [30.88, 28.2, 32.78, 30.3], color: RUG_TONES.meeting.color, inner: RUG_TONES.meeting.inner, radius: 0.12, kind: "rug" },
  { box: [2.8, 10.2, 43.0, 10.95], color: RUG_TONES.runner.color, inner: RUG_TONES.runner.inner, radius: 0.18, kind: "runner" },
  { box: [3.6, 22.4, 41.2, 23.1], color: RUG_TONES.runner.color, inner: RUG_TONES.runner.inner, radius: 0.18, kind: "runner" },
  { box: [37.15, 26.55, 44.25, 28.05], color: COLORS.platform, inner: COLORS.platformGlow, radius: 0.3, kind: "platform" },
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

export function corridorRects(): Box[] {
  const inner = INNER;
  const rooms = Object.values(house.rooms).map((r): Box => [r.x - WALL_T, r.y - WALL_T, r.x + r.w + WALL_T, r.y + r.h + WALL_T]);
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
    const list = this.lists.get(material) ?? [];
    list.push(g);
    this.lists.set(material, list);
  }
  box(material: THREE.Material, b: Box, y0: number, y1: number): void {
    this.add(material, new THREE.BoxGeometry(b[2] - b[0], y1 - y0, b[3] - b[1]), (b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  }
  meshes(name: string, shadow = true): THREE.Mesh[] {
    return [...this.lists.entries()].map(([m, list]) => {
      const mesh = new THREE.Mesh(mergeGeometries(list, false)!, m);
      mesh.name = name;
      mesh.castShadow = shadow && !m.transparent;
      mesh.receiveShadow = true;
      return mesh;
    });
  }
}

function roundedRect(w: number, d: number, r: number, depth: number): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(-w / 2 + r, -d / 2);
  sh.lineTo(w / 2 - r, -d / 2);
  sh.absarc(w / 2 - r, -d / 2 + r, r, -Math.PI / 2, 0, false);
  sh.lineTo(w / 2, d / 2 - r);
  sh.absarc(w / 2 - r, d / 2 - r, r, 0, Math.PI / 2, false);
  sh.lineTo(-w / 2 + r, d / 2);
  sh.absarc(-w / 2 + r, d / 2 - r, r, Math.PI / 2, Math.PI, false);
  sh.lineTo(-w / 2, -d / 2 + r);
  sh.absarc(-w / 2 + r, -d / 2 + r, r, Math.PI, Math.PI * 1.5, false);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 10 });
  g.rotateX(-Math.PI / 2);
  return g;
}

type FloorRect = { box: Box; color: string; origin: [number, number] };

export function floorRects(): FloorRect[] {
  const rooms = Object.entries(house.rooms).map(([id, r]): FloorRect => ({ box: [r.x, r.y, r.x + r.w, r.y + r.h], color: ROOM_TINTS[id], origin: [r.x, r.y] }));
  const corridors = corridorRects().map((b): FloorRect => ({ box: b, color: ROOM_TINTS.koridor, origin: [0, 0] }));
  return [...rooms, ...corridors];
}

export type Building = {
  group: THREE.Group;
  space: Space;
  exterior: Exterior;
  update(time: number, dt: number, actors: Point[]): void;
  doorOpen(): number[];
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

export function contactBoxes(): Box[] {
  const items = house.items.filter((i) => !NO_CONTACT.has(i.item)).map((i) => i.box);
  const decor = house.obstacles.filter((o) => !PARTITIONS[o.name]).map((o) => o.box);
  return [...items, ...decor];
}

export function buildBuilding(options: { reducedMotion?: boolean; quality?: Quality } = {}): Building {
  const quality = options.quality ?? QUALITY;
  const group = new THREE.Group();
  group.name = "building";
  const wallMat = std(COLORS.wall, 0.82);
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
  const hullLight = std(COLORS.hullLight, 0.4, { emissive: new THREE.Color(COLORS.hullLight), emissiveIntensity: GLOW.hull });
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

  const bounds = houseBounds();
  const hull = hullBox();
  const solid = new Collector();
  const tops = new Collector();
  const flat = new Collector();
  const glow = new Collector();
  const clear = new Collector();

  const hw = hull[2] - hull[0];
  const hd = hull[3] - hull[1];
  const hullGeo = roundedRect(hw, hd, 0.5, HULL_DEPTH - 0.06);
  solid.add(hullMat, hullGeo, (hull[0] + hull[2]) / 2, -HULL_DEPTH, (hull[1] + hull[3]) / 2);
  tops.add(deckMat, roundedRect(hw - 0.08, hd - 0.08, 0.46, 0.05), (hull[0] + hull[2]) / 2, -0.07, (hull[1] + hull[3]) / 2);
  solid.box(slabMat, bounds, -0.07, -0.004);
  const lightStep = 1.6;
  for (let x = hull[0] + 1.2; x < hull[2] - 1.1; x += lightStep) {
    glow.box(hullLight, [x - 0.12, hull[3] - 0.004, x + 0.12, hull[3] + 0.008], -0.3, -0.26);
  }
  for (let z = hull[1] + 1.2; z < hull[3] - 1.1; z += lightStep) {
    glow.box(hullLight, [hull[2] - 0.004, z - 0.12, hull[2] + 0.008, z + 0.12], -0.3, -0.26);
  }
  solid.box(trimMat, [hull[0] + 0.5, hull[3] - 0.002, hull[2] - 0.5, hull[3] + 0.006], -0.13, -0.115);
  solid.box(trimMat, [hull[2] - 0.002, hull[1] + 0.5, hull[2] + 0.006, hull[3] - 0.5], -0.13, -0.115);

  const gap = new THREE.Mesh(new THREE.PlaneGeometry(bounds[2] - bounds[0], bounds[3] - bounds[1]), gapMat);
  gap.rotation.x = -Math.PI / 2;
  gap.position.set((bounds[0] + bounds[2]) / 2, -0.003, (bounds[1] + bounds[3]) / 2);
  gap.receiveShadow = true;
  group.add(gap);

  const rects = floorRects();
  const tiles: { x0: number; y0: number; x1: number; y1: number; color: string }[] = [];
  for (const r of rects) {
    const ox = r.origin[0];
    const oy = r.origin[1];
    const i0 = Math.floor((r.box[0] - ox) / TILE + 1e-6);
    const j0 = Math.floor((r.box[1] - oy) / TILE + 1e-6);
    for (let j = j0; oy + j * TILE < r.box[3] - 1e-6; j++)
      for (let i = i0; ox + i * TILE < r.box[2] - 1e-6; i++) {
        const x0 = Math.max(ox + i * TILE, r.box[0]);
        const y0 = Math.max(oy + j * TILE, r.box[1]);
        const x1 = Math.min(ox + (i + 1) * TILE, r.box[2]);
        const y1 = Math.min(oy + (j + 1) * TILE, r.box[3]);
        if (x1 - x0 > 0.02 && y1 - y0 > 0.02) tiles.push({ x0, y0, x1, y1, color: (i + j) % 2 ? r.color : shade(r.color, FLOOR_CHECKER) });
      }
  }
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
    flat.box(thresholdMat, plate, -0.004, 0.004);
  }
  for (const line of roomLines()) glow.box(accentLine(line.room), line.box, 0.0, ROOM_LINE.height);

  const pieces = wallPieces();
  for (const p of pieces) {
    if (p.glass) {
      clear.box(p.kind === "glass-partition" ? partGlass : glassMat, p.box, p.y0, p.y1);
      const cap = p.kind === "glass-partition" ? 0.012 : 0.008;
      tops.box(frameMat, p.box, p.y1, p.y1 + cap);
      continue;
    }
    solid.box(wallMat, p.box, p.y0, p.y1);
    const top = p.y1 === (p.height === "full" ? FULL_WALL_HEIGHT : CUT_WALL_HEIGHT);
    if (top) tops.add(cutMat, new THREE.PlaneGeometry(p.box[2] - p.box[0], p.box[3] - p.box[1]).rotateX(-Math.PI / 2), (p.box[0] + p.box[2]) / 2, p.y1 + 0.0015, (p.box[1] + p.box[3]) / 2);
    if (top && p.height === "cut") {
      const along = horizontal(p.box);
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
    const face = along ? wall.box[3] : wall.box[2];
    const a0 = along ? wall.box[0] : wall.box[1];
    const a1 = along ? wall.box[2] : wall.box[3];
    const s0 = Math.max(a0, 0);
    const s1 = Math.min(a1, along ? INNER[2] : INNER[3]);
    if (s1 - s0 < 0.2) continue;
    const strip = (a: number, b: number, y0: number, y1: number, t: number, m: THREE.Material, target: Collector = solid) => {
      const bx: Box = along ? [a, face, b, face + t] : [face, a, face + t, b];
      target.box(m, bx, y0, y1);
    };
    const open = house.windows.filter((o) => o.side === wall.outer && o.b > s0 && o.a < s1);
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
    for (const [a, b] of segs) strip(a, b, 0, 0.08, 0.02, baseMat);
    strip(s0 + 0.05, s1 - 0.05, FULL_WALL_HEIGHT - 0.24, FULL_WALL_HEIGHT - 0.215, 0.02, stripMat, glow);
    for (let a = Math.ceil((s0 + 0.6) / 1.2) * 1.2; a < s1 - 0.1; a += 1.2) {
      if (inOpen(a)) continue;
      strip(a - 0.006, a + 0.006, 0.1, FULL_WALL_HEIGHT - 0.3, 0.006, seamMat);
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
    if (r.kind === "platform") {
      flat.add(rugMat(r.color), roundedRect(w, d, r.radius, 0.012), cx, 0.0, cz);
      flat.add(rugMat(r.inner, true), roundedRect(w - 0.1, d - 0.1, r.radius - 0.05, 0.003), cx, 0.012, cz);
      flat.add(rugMat(r.color), roundedRect(w - 0.16, d - 0.16, r.radius - 0.08, 0.004), cx, 0.0125, cz);
      continue;
    }
    flat.add(rugMat(r.color), roundedRect(w, d, r.radius, 0.006), cx, 0.002, cz);
    flat.add(rugMat(r.inner), roundedRect(w - 0.26, d - 0.26, Math.max(r.radius - 0.1, 0.04), 0.006), cx, 0.0045, cz);
  }

  const preset = QUALITY_PRESETS[quality];
  if (preset.wallAo) group.add(wallOcclusion(pieces.filter((p) => !p.glass && p.y0 === 0).map((p) => p.box)));
  if (preset.contact) group.add(contactShadows(contactBoxes()));

  for (const m of [...solid.meshes("wall"), ...tops.meshes("wall.top", false), ...flat.meshes("rug", false), ...glow.meshes("glow.strip", false), ...clear.meshes("glass", false)]) {
    if (m.material === glassMat || m.material === partGlass) m.renderOrder = 3;
    group.add(m);
  }

  const doorMat = std(COLORS.door, 0.45);
  const stripMats = new Map<string, THREE.Material>();
  const accentMat = (room: string, strength: number) => {
    const color = ROOM_ACCENT[room] ?? COLORS.doorStrip;
    const key = `${color}|${strength}`;
    let m = stripMats.get(key);
    if (!m) {
      m = std(color, 0.4, { emissive: new THREE.Color(color), emissiveIntensity: strength });
      stripMats.set(key, m);
    }
    return m;
  };
  const infos = doorInfos();
  const leaves = doorLeaves();
  const open = infos.map(() => 0);
  const leafMeshes = leaves.map((l) => {
    const w = l.closed[2] - l.closed[0];
    const d = l.closed[3] - l.closed[1];
    const g = new THREE.Group();
    g.name = "door.leaf";
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w, CUT_WALL_HEIGHT - 0.03, d), doorMat);
    panel.position.y = (CUT_WALL_HEIGHT - 0.03) / 2;
    panel.castShadow = panel.receiveShadow = true;
    const horizontalLeaf = w > d;
    const line = new THREE.Mesh(horizontalLeaf ? new THREE.BoxGeometry(w - 0.06, 0.012, d + 0.004) : new THREE.BoxGeometry(w + 0.004, 0.012, d - 0.06), accentMat(infos[l.door].room, GLOW.door));
    line.position.y = CUT_WALL_HEIGHT - 0.09;
    g.add(panel, line);
    g.position.set((l.closed[0] + l.closed[2]) / 2, 0, (l.closed[1] + l.closed[3]) / 2);
    group.add(g);
    return g;
  });

  const place = () =>
    leaves.forEach((l, k) => {
      const shift = l.dir * l.travel * smoothstep(open[l.door]) * 0.98;
      const cx = (l.closed[0] + l.closed[2]) / 2;
      const cz = (l.closed[1] + l.closed[3]) / 2;
      const hz = infos[l.door].horizontal;
      leafMeshes[k].position.set(cx + (hz ? shift : 0), 0, cz + (hz ? 0 : shift));
    });
  place();

  return {
    group,
    space,
    exterior,
    update(time, dt, actors) {
      space.update(time);
      exterior.update(time);
      infos.forEach((d, k) => {
        const target = doorOpenTarget(d, actors);
        open[k] += (target - open[k]) * Math.min(1, dt * DOOR_RATE);
        if (Math.abs(target - open[k]) < 1e-3) open[k] = target;
      });
      place();
    },
    doorOpen: () => [...open],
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
