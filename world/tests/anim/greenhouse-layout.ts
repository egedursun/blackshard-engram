import { house, type Box, type HouseDoor, type HouseItem, type HouseObstacle, type HouseRoom, type HouseWall, type Pair } from "../../src/house";
import { stationSpan } from "../../src/items/greenhouse";

export const GREENHOUSE_ROOM_ID = "sera";

export const GREENHOUSE_SIZE = 12;

export const GREENHOUSE_ORIGIN: Pair = [house.rooms.sera.x, house.rooms.sera.y];

type Facing = "south" | "north" | "east" | "west";

type Station = { id: string; item: string; name: string; at: Pair; facing: Facing; w: number; d: number; tool: number; work: number };

type Decor = { name: string; at: Pair; w: number; d: number; facing: Facing };

const BED = { w: 2.2, d: 1.0 };
const POT = { w: 1.5, d: 1.0 };
const STAND_GAP = 0.45;
const POSE_GAP = 0.42;

const NORTH_A = 0.85;
const NORTH_B = 3.45;
const SOUTH_B = 7.5;
const SOUTH_A = 10.1;
const COL_1 = 1.55;
const COL_2 = 3.95;

const flip = (v: number) => GREENHOUSE_SIZE - v;

function bed(n: number, at: Pair, kind = BED): Station {
  const span = stationSpan(kind.w);
  return { id: `plant_bed_${n}`, item: "plant_bed", name: "sera yatağı", at, facing: "south", w: kind.w, d: kind.d, tool: span.rackX, work: span.bedX };
}

export const STATIONS: Station[] = [
  bed(1, [COL_1, NORTH_A]),
  bed(2, [COL_1, NORTH_B]),
  bed(3, [COL_2, NORTH_A]),
  bed(4, [COL_1, SOUTH_B]),
  bed(5, [COL_2, SOUTH_B]),
  bed(6, [COL_1, SOUTH_A]),
  bed(7, [flip(COL_1), NORTH_B]),
  bed(8, [flip(COL_1), NORTH_A]),
  bed(9, [flip(COL_2), NORTH_A], POT),
  bed(10, [flip(COL_1), SOUTH_B], POT),
  bed(11, [flip(COL_2), SOUTH_B], POT),
  bed(12, [flip(COL_1), SOUTH_A], POT),
];

export const BENCH = { at: [COL_2, SOUTH_A] as Pair, w: 1.6, d: 0.42, facing: "south" as Facing };

export const DECOR: Decor[] = [
  { name: "saksi tezgahi", at: [COL_2, NORTH_B], w: 2.0, d: 0.95, facing: "south" },
  { name: "fide rafi", at: [flip(COL_2), NORTH_B], w: 2.0, d: 0.7, facing: "south" },
  { name: "alet dolabi", at: [flip(COL_2), SOUTH_A], w: 1.4, d: 0.6, facing: "south" },
  { name: "sera havuzu", at: [6, 6], w: 1.1, d: 1.1, facing: "south" },
  { name: "bahce muslugu", at: [0.25, 2.15], w: 0.8, d: 0.4, facing: "east" },
  { name: "alet askisi", at: [0.2, 8.8], w: 1.0, d: 0.2, facing: "east" },
  { name: "toprak cuvali", at: [flip(0.25), 8.8], w: 0.8, d: 0.4, facing: "west" },
  { name: "saksi yigini", at: [flip(0.25), 11.2], w: 0.6, d: 0.4, facing: "west" },
  { name: "cicek kasasi", at: [1.55, 11.75], w: 2.2, d: 0.4, facing: "north" },
  { name: "cicek kasasi", at: [8.05, 11.75], w: 1.5, d: 0.4, facing: "north" },
  { name: "cicek kasasi", at: [10.45, 11.75], w: 2.2, d: 0.4, facing: "north" },
];

function rotate(f: Facing, x: number, z: number): Pair {
  if (f === "south") return [x, z];
  if (f === "north") return [-x, -z];
  if (f === "east") return [z, -x];
  return [-z, x];
}

function rect(at: Pair, w: number, d: number, f: Facing): Box {
  const [hx, hz] = f === "south" || f === "north" ? [w / 2, d / 2] : [d / 2, w / 2];
  return [at[0] - hx, at[1] - hz, at[0] + hx, at[1] + hz];
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

function shift(o: Pair, p: Pair): Pair {
  return [r3(o[0] + p[0]), r3(o[1] + p[1])];
}

function shiftBox(o: Pair, b: Box): Box {
  return [r3(o[0] + b[0]), r3(o[1] + b[1]), r3(o[0] + b[2]), r3(o[1] + b[3])];
}

function localPoint(s: { at: Pair; facing: Facing }, x: number, z: number): Pair {
  const [dx, dz] = rotate(s.facing, x, z);
  return [s.at[0] + dx, s.at[1] + dz];
}

export function stationItem(s: Station, o: Pair): HouseItem {
  const front = s.d / 2;
  return {
    id: s.id,
    item: s.item,
    room: GREENHOUSE_ROOM_ID,
    name: s.name,
    box: shiftBox(o, rect(s.at, s.w, s.d, s.facing)),
    stand: shift(o, localPoint(s, s.tool, front + STAND_GAP)),
    look: shift(o, localPoint(s, s.tool, 0)),
    pose: shift(o, localPoint(s, s.work, front + POSE_GAP)),
    pose_look: shift(o, localPoint(s, s.work, 0)),
  };
}

export function benchItem(o: Pair, id = "bench_greenhouse"): HouseItem {
  const b = BENCH;
  const front = b.d / 2;
  return {
    id,
    item: "bench",
    room: GREENHOUSE_ROOM_ID,
    name: "sera bankı",
    box: shiftBox(o, rect(b.at, b.w, b.d, b.facing)),
    stand: shift(o, localPoint(b, 0, front + 0.44)),
    look: shift(o, localPoint(b, 0, 0)),
    pose: shift(o, localPoint(b, 0, 0)),
    pose_look: shift(o, localPoint(b, 0, front + 1.1)),
  };
}

export function greenhouseItems(o: Pair = GREENHOUSE_ORIGIN): HouseItem[] {
  return [...STATIONS.map((s) => stationItem(s, o)), benchItem(o)];
}

export function greenhouseDecor(o: Pair = GREENHOUSE_ORIGIN): HouseObstacle[] {
  return DECOR.map((d) => ({ name: d.name, box: shiftBox(o, rect(d.at, d.w, d.d, d.facing)) }));
}

export const WALL_T = 0.16;
export const DOOR = { a: 5.3, b: 6.7 };

export function greenhouseRoom(o: Pair = GREENHOUSE_ORIGIN): HouseRoom {
  return { x: o[0], y: o[1], w: GREENHOUSE_SIZE, h: GREENHOUSE_SIZE };
}

export function greenhouseDoors(o: Pair = GREENHOUSE_ORIGIN): HouseDoor[] {
  return [{ room: GREENHOUSE_ROOM_ID, side: "üst", a: r3(o[0] + DOOR.a), b: r3(o[0] + DOOR.b) }];
}

export function greenhouseWalls(o: Pair = GREENHOUSE_ORIGIN): HouseWall[] {
  const [x0, y0] = o;
  const x1 = x0 + GREENHOUSE_SIZE;
  const y1 = y0 + GREENHOUSE_SIZE;
  const t = WALL_T;
  const b = (v: Box): Box => v.map(r3) as Box;
  return [
    { box: b([x0 - t, y0 - t, x0 + DOOR.a, y0]), outer: null, height: "cut" },
    { box: b([x0 + DOOR.b, y0 - t, x1 + t, y0]), outer: null, height: "cut" },
    { box: b([x1, y0 - t, x1 + t, y1 + t]), outer: "right", height: "cut" },
    { box: b([x0 - t, y1, x1 + t, y1 + t]), outer: "bottom", height: "cut" },
    { box: b([x0 - t, y0 - t, x0, y1 + t]), outer: "left", height: "cut" },
  ];
}
