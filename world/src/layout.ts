import { findPath, makeGrid, pathLength, type Grid } from "./anim/planner";
import { DOOR_SIDE, clip, house, overlaps, roomBox, type Box, type HouseItem, type Side } from "./house";

export type Point = { x: number; y: number };

export type Item = {
  id: string;
  kind: string;
  box: Box;
  stand: Point;
  pose: Point;
  lookAt: Point;
  poseLookAt: Point;
  look: number;
  pose_look: number;
};

export type Wall = { box: Box; height: "full" | "cut"; outer: Side | null; kind: "wall" | "partition" };
export type Opening = { side: Side; from: number; to: number };
export type Door = Opening & { center: Point; inward: Point };

export const ROOM_ID = "atolye";
export const FULL_WALL_HEIGHT = 3.0;
export const CUT_WALL_HEIGHT = house.wall_cut_height;
export const ACTOR_RADIUS = house.actor_radius;
export const GRID_STEP = house.grid;
export const WINDOW_SILL = 0.95;
export const WINDOW_HEAD = 2.55;
export const WALK_SPEED = 2.0;
export const TELEPORT_SECONDS = 1.0;
export const SIT_SIDE = 0.5;
export const PARTITION = "ses odasi duvari";

export function headingOf(dx: number, dy: number): number {
  return Math.atan2(dx, dy);
}

export const roomRect: Box = roomBox(ROOM_ID);

export const room = {
  id: ROOM_ID,
  name: { tr: "Atölye", en: "Workshop" },
  x: roomRect[0],
  y: roomRect[1],
  w: roomRect[2] - roomRect[0],
  d: roomRect[3] - roomRect[1],
};

const reach: Box = [roomRect[0] - 0.2, roomRect[1] - 0.2, roomRect[2] + 0.2, roomRect[3] + 0.2];

export function toItem(h: HouseItem): Item {
  const p = (q: [number, number]): Point => ({ x: q[0], y: q[1] });
  return {
    id: h.id,
    kind: h.item,
    box: h.box,
    stand: p(h.stand),
    pose: p(h.pose),
    lookAt: p(h.look),
    poseLookAt: p(h.pose_look),
    look: headingOf(h.look[0] - h.stand[0], h.look[1] - h.stand[1]),
    pose_look: headingOf(h.pose_look[0] - h.pose[0], h.pose_look[1] - h.pose[1]),
  };
}

export const roomItems: HouseItem[] = house.items.filter((i) => i.room === ROOM_ID);

export const typewriters: Item[] = roomItems.filter((i) => i.item === "typewriter").map(toItem);

export const walls: Wall[] = [
  ...house.walls.flatMap((w) => {
    const c = clip(w.box, reach);
    return c ? [{ box: c, height: w.height, outer: w.outer, kind: "wall" as const }] : [];
  }),
  ...house.obstacles
    .filter((o) => o.name === PARTITION && overlaps(o.box, roomRect))
    .map((o) => ({ box: o.box, height: "cut" as const, outer: null, kind: "partition" as const })),
];

export const decor = house.obstacles.filter((o) => o.name !== PARTITION && overlaps(o.box, roomRect));

function edgeBand(side: Side, from: number, to: number): Box {
  const e = 0.25;
  if (side === "top") return [from, roomRect[1] - e, to, roomRect[1] + e];
  if (side === "bottom") return [from, roomRect[3] - e, to, roomRect[3] + e];
  if (side === "left") return [roomRect[0] - e, from, roomRect[0] + e, to];
  return [roomRect[2] - e, from, roomRect[2] + e, to];
}

export const windows: Opening[] = house.windows
  .map((w) => {
    const along = w.side === "top" || w.side === "bottom" ? [roomRect[0], roomRect[2]] : [roomRect[1], roomRect[3]];
    return { side: w.side, from: Math.max(w.a, along[0]), to: Math.min(w.b, along[1]) };
  })
  .filter((w) => w.to - w.from > 0.05 && house.walls.some((x) => x.outer === w.side && overlaps(x.box, edgeBand(w.side, w.from, w.to))));

export const doors: Door[] = house.doors
  .filter((d) => d.room === ROOM_ID)
  .map((d) => {
    const side = DOOR_SIDE[d.side];
    const mid = (d.a + d.b) / 2;
    const center =
      side === "top" ? { x: mid, y: roomRect[1] } : side === "bottom" ? { x: mid, y: roomRect[3] } : side === "left" ? { x: roomRect[0], y: mid } : { x: roomRect[2], y: mid };
    const inward = side === "top" ? { x: 0, y: 1 } : side === "bottom" ? { x: 0, y: -1 } : side === "left" ? { x: 1, y: 0 } : { x: -1, y: 0 };
    return { side, from: d.a, to: d.b, center, inward };
  });

export const entrance: Door = doors.find((d) => d.side === "bottom") ?? doors[0];

export const blockers: Box[] = [
  ...house.walls.map((w) => w.box),
  ...house.items.map((i) => i.box),
  ...house.obstacles.map((o) => o.box),
].filter((b) => overlaps(b, reach, 1));

export const grid: Grid = makeGrid([roomRect[0] - 0.6, roomRect[1] - 0.6, roomRect[2] + 0.6, roomRect[3] + 0.6], blockers, ACTOR_RADIUS, GRID_STEP);

export const start: Point = { ...entrance.center };

function routeTo(item: Item): Point[] {
  const p = findPath(grid, start, item.stand);
  if (!p) throw new Error(`no path to ${item.id}`);
  return p;
}

export const routes: Record<string, Point[]> = Object.fromEntries(typewriters.map((t) => [t.id, routeTo(t)]));

export const typewriter: Item = typewriters.reduce((best, t) => (pathLength(routes[t.id]) < pathLength(routes[best.id]) ? t : best));

export const route: Point[] = routes[typewriter.id];

export const startLook = headingOf(entrance.inward.x, entrance.inward.y);

export function rightOf(heading: number): Point {
  return { x: -Math.cos(heading), y: Math.sin(heading) };
}

export function forwardOf(heading: number): Point {
  return { x: Math.sin(heading), y: Math.cos(heading) };
}
