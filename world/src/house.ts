import raw from "../layout/ev-yerlesimi.json";

export type Box = [number, number, number, number];
export type Pair = [number, number];
export type Side = "top" | "bottom" | "left" | "right";

export type HouseRoom = { x: number; y: number; w: number; h: number };
export type HouseSpace = HouseRoom & { kind: "court" | "reserved" };
export type HouseWall = { box: Box; outer: Side | null; height: "full" | "cut" };
export type HouseDoor = { room: string; side: "üst" | "alt" | "sol" | "sağ"; a: number; b: number };
export type HouseWindow = { side: Side; a: number; b: number };
export type HouseObstacle = { name: string; box: Box };
export type HouseView = { room: string; side: "üst" | "sol"; a: number; b: number; wa: number; wb: number; sill: number; head: number };
export type HouseSkylight = { room: string; box: Box };
export type HouseItem = {
  id: string;
  item: string;
  room: string;
  name?: string;
  box: Box;
  stand: Pair;
  look: Pair;
  pose: Pair;
  pose_look: Pair;
  alt?: { stand: Pair; pose: Pair; look: Pair };
  // Which of its model's designs the piece shows, where the recipe fixes it (the gallery's works and sculptures).
  variant?: number;
};

export type House = {
  unit: string;
  rooms: Record<string, HouseRoom>;
  spaces: Record<string, HouseSpace>;
  doors: HouseDoor[];
  walls: HouseWall[];
  items: HouseItem[];
  obstacles: HouseObstacle[];
  windows: HouseWindow[];
  views: HouseView[];
  skylights: HouseSkylight[];
  actor_radius: number;
  grid: number;
  wall_cut_height: number;
  // The door head in first person, under the lintels over every door; the drones fly under it (server body/drones.rs).
  door_head: number;
};

// The shipped layout leaves out an item's pose and pose look where they are its stand and look, and ships each obstacle
// as a row [name, x0, y0, x1, y1] (vite.config.ts shippedLayout); they are put back here, so the screen reads every item
// and obstacle whole.
export function expandLayout<T extends { items: { stand: Pair; look: Pair; pose?: Pair; pose_look?: Pair }[]; obstacles?: unknown[] }>(layout: T): T {
  for (const i of layout.items) {
    i.pose ??= i.stand;
    i.pose_look ??= i.look;
  }
  if (layout.obstacles) layout.obstacles = layout.obstacles.map((o) => (Array.isArray(o) ? { name: o[0], box: o.slice(1) } : o));
  return layout;
}

export const house = expandLayout(raw as unknown as House);

export const DOOR_SIDE: Record<HouseDoor["side"], Side> = { üst: "top", alt: "bottom", sol: "left", sağ: "right" };

export function roomBox(id: string): Box {
  const r = house.rooms[id];
  if (!r) throw new Error(`unknown room: ${id}`);
  return [r.x, r.y, r.x + r.w, r.y + r.h];
}

export function spaceBox(id: string): Box {
  const r = house.spaces[id];
  if (!r) throw new Error(`unknown space: ${id}`);
  return [r.x, r.y, r.x + r.w, r.y + r.h];
}

export function overlaps(a: Box, b: Box, margin = 0): boolean {
  return a[0] < b[2] + margin && a[2] > b[0] - margin && a[1] < b[3] + margin && a[3] > b[1] - margin;
}

export function clip(a: Box, b: Box): Box | null {
  const out: Box = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return out[2] - out[0] > 1e-6 && out[3] - out[1] > 1e-6 ? out : null;
}

export function inside(x: number, y: number, b: Box): boolean {
  return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
}

export function distanceToBox(x: number, y: number, b: Box): number {
  const dx = Math.max(b[0] - x, 0, x - b[2]);
  const dy = Math.max(b[1] - y, 0, y - b[3]);
  return Math.hypot(dx, dy);
}

export function houseBounds(): Box {
  let b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const w of house.walls) b = [Math.min(b[0], w.box[0]), Math.min(b[1], w.box[1]), Math.max(b[2], w.box[2]), Math.max(b[3], w.box[3])];
  return b;
}
