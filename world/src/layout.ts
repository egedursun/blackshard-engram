export type Point = { x: number; y: number };

export type Wall = {
  id: string;
  from: Point;
  to: Point;
  thickness: number;
  height: "full" | "cut";
};

export type WindowOpening = {
  wall: string;
  from: number;
  to: number;
  sill: number;
  head: number;
};

export type Item = {
  id: string;
  kind: string;
  box: { x: number; y: number; w: number; d: number; h: number };
  stand: Point;
  look: number;
  pose: Point;
  pose_look: number;
};

export type Room = {
  id: string;
  name: { tr: string; en: string };
  x: number;
  y: number;
  w: number;
  d: number;
};

export const FULL_WALL_HEIGHT = 3.0;
export const CUT_WALL_HEIGHT = 0.35;
export const WALK_SPEED = 2.0;
export const TELEPORT_SECONDS = 1.0;

export const NORTH = Math.PI;

export const room: Room = {
  id: "atolye",
  name: { tr: "Atölye", en: "Workshop" },
  x: 0,
  y: 0,
  w: 8,
  d: 6,
};

const T = 0.2;

export const walls: Wall[] = [
  { id: "north", from: { x: -T, y: -T / 2 }, to: { x: room.w + T, y: -T / 2 }, thickness: T, height: "full" },
  { id: "west", from: { x: -T / 2, y: 0 }, to: { x: -T / 2, y: room.d + T }, thickness: T, height: "full" },
  { id: "south", from: { x: 0, y: room.d + T / 2 }, to: { x: room.w + T, y: room.d + T / 2 }, thickness: T, height: "cut" },
  { id: "east", from: { x: room.w + T / 2, y: 0 }, to: { x: room.w + T / 2, y: room.d }, thickness: T, height: "cut" },
];

export const windows: WindowOpening[] = [{ wall: "north", from: 1.0, to: 5.8, sill: 0.95, head: 2.55 }];

export type Door = { wall: string; from: number; to: number };

export const doors: Door[] = [{ wall: "east", from: 3.7, to: 4.9 }];

export const typewriter: Item = {
  id: "typewriter.1",
  kind: "typewriter",
  box: { x: 2.75, y: 0.22, w: 1.3, d: 0.68, h: 0.95 },
  stand: { x: 3.88, y: 1.74 },
  look: NORTH,
  pose: { x: 3.4, y: 1.28 },
  pose_look: NORTH,
};

export const start: Point = { x: 1.35, y: 4.75 };

export const startLook = Math.PI / 4;

export const route: Point[] = [start, { x: 2.7, y: 3.05 }, typewriter.stand];

export const chairRest = { dx: 0.0, dy: 0.34, turn: -0.35 };
