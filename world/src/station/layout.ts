import raw from "../../layout/istasyon.json";
import type { Box, HouseItem, HouseObstacle } from "../house";

export type Face = "north" | "south" | "east" | "west";
export type VenueKind = "street" | "pavilion" | "beach" | "garden";
export type Gate = { side: Face; box: Box };
export type Section = { id: string; box: Box; pending: boolean };
export type Venue = { id: string; kind: VenueKind; box: Box; gates: Gate[]; sections: Section[]; pending: boolean; soon: Box[] };
export type Band = { id: string; axis: "x" | "y"; box: Box };
export type StationWall = { box: Box; kind: "far" | "near" | "parapet" | "bridge" | "venue" | "verge" | "building" | "water"; side: string; venue?: string };
export type StationObstacle = HouseObstacle & { face: Face; venue?: string };
export type StationLight = { at: [number, number]; height: number; kind: "lamp" | "feature" | "soon"; venue?: string };

export type Station = {
  path_w: number;
  paving_w: number;
  site: Box;
  hull: Box;
  house_block: Box;
  deck: Box[];
  airlock: { door: Box; bridge: Box; outer: Box; x: number };
  venues: Venue[];
  bands: Band[];
  paving: Box[];
  plazas: Box[];
  details: { name: string; box: Box; venue?: string }[];
  walls: StationWall[];
  obstacles: StationObstacle[];
  items: HouseItem[];
  lights: StationLight[];
};

export const station = raw as unknown as Station;

export function inBox(x: number, y: number, b: Box): boolean {
  return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
}

export function venueAt(x: number, y: number): Venue | null {
  return station.venues.find((v) => inBox(x, y, v.box)) ?? null;
}

export function inAirlock(x: number, y: number): boolean {
  const a = station.airlock;
  return inBox(x, y, a.bridge) || inBox(x, y, a.outer) || inBox(x, y, a.door);
}

export function onStation(x: number, y: number): boolean {
  return station.deck.some((b) => inBox(x, y, b)) || inAirlock(x, y);
}

/// Every box the engram cannot walk through on the station: hull, parapets, kerbs, dressing and venue furniture.
export function stationBlockerBoxes(): Box[] {
  return [...station.walls.map((w) => w.box), ...station.obstacles.map((o) => o.box), ...station.items.map((i) => i.box)];
}

/// The corridor floor just inside the airlock's house door: where a walk home ends.
export function homeDoor(radius: number): { x: number; y: number } {
  const d = station.airlock.door;
  return { x: (d[0] + d[2]) / 2, y: d[3] + radius + 0.4 };
}

/// A free point just inside each venue's gate.
export function gateInside(g: Gate, reach = 1.2): { x: number; y: number } {
  const cx = (g.box[0] + g.box[2]) / 2;
  const cy = (g.box[1] + g.box[3]) / 2;
  const d = { south: [0, -1], north: [0, 1], east: [-1, 0], west: [1, 0] }[g.side];
  return { x: cx + d[0] * reach, y: cy + d[1] * reach };
}
