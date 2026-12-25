import raw from "../../layout/istasyon.json";
import type { Box, HouseItem, HouseObstacle, Side } from "../house";

export type VenueKind = "street" | "pavilion" | "beach" | "garden";
export type Gate = { side: "north" | "south" | "east" | "west"; box: Box };
export type Venue = { id: string; kind: VenueKind; box: Box; gates: Gate[] };
export type Band = { id: string; axis: "x" | "y"; box: Box };
export type StationWall = { box: Box; kind: "far" | "near" | "bridge" | "venue" | "building"; height?: "full" | "cut"; side: Side | "north" | "south" | "east" | "west" | "partition"; venue?: string };
export type StationObstacle = HouseObstacle & { face: "north" | "south" | "east" | "west" };

export type Station = {
  path_w: number;
  site: Box;
  hull: Box;
  deck: Box[];
  airlock: { door: Box; bridge: Box; x: number };
  venues: Venue[];
  bands: Band[];
  paving: Box[];
  plazas: Box[];
  details: { name: string; box: Box }[];
  features: { kind: "floor" | "awning" | "lights" | "frame"; name: string; box: Box }[];
  service: { id: string; home: [number, number]; seats: { item: string; route: [number, number][]; top: [number, number]; h: number }[] }[];
  house_block: Box;
  walls: StationWall[];
  obstacles: StationObstacle[];
  items: HouseItem[];
};

export const station = raw as unknown as Station;

export function inBox(x: number, y: number, b: Box): boolean {
  return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
}

export function venueAt(x: number, y: number): Venue | null {
  return station.venues.find((v) => inBox(x, y, v.box)) ?? null;
}

export function onStation(x: number, y: number): boolean {
  return station.deck.some((b) => inBox(x, y, b)) || inBox(x, y, station.airlock.bridge);
}

export function mapBox(): Box {
  const s = station.site;
  const h = station.hull;
  return [Math.min(s[0], h[0]), Math.min(s[1], h[1]), Math.max(s[2], h[2]), Math.max(s[3], h[3])];
}

export function venueWalls(): StationWall[] {
  return station.walls.filter((w) => w.kind === "venue");
}
