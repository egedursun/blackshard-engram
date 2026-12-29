import type { Box, HouseItem } from "../house";
import type { Placement } from "../items/spec";

// The station loads after the house. Until then this registry is empty; it is the only station module the startup bundle carries.
// surfaces: what a bare or shod foot steps on where it is not the station's stone paving (the beach's sand, its
// water and its decks), first match wins; the footstep sounds read it.
export type StationSurface = "sand" | "water" | "tile";
export type StationBrief = { hull: Box; site: Box; items: HouseItem[]; placements: Placement[]; blockers: Box[]; surfaces?: { box: Box; kind: StationSurface }[] };

// How tall a whole-map view frames: the hull's glazed wall tops out at 7.2 m.
export const STATION_VIEW_TOP = 7.2;

let brief: StationBrief | null = null;
const listeners = new Set<() => void>();

export function registerStation(b: StationBrief): void {
  brief = b;
  for (const f of listeners) f();
}

export function stationLoaded(): boolean {
  return brief !== null;
}

export function stationHull(): Box | null {
  return brief?.hull ?? null;
}

/// Whether a floor point is out in the station rather than in the house with its outer deck.
export function onStationFloor(p: { x: number; y: number }): boolean {
  if (!brief) return false;
  const [h, s] = [brief.hull, brief.site];
  const inside = (b: Box) => p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3];
  return inside(h) && !inside(s);
}

export function stationItems(): HouseItem[] {
  return brief?.items ?? [];
}

export function stationPlacements(): Placement[] {
  return brief?.placements ?? [];
}

export function stationBlockers(): Box[] {
  return brief?.blockers ?? [];
}

/// What the ground is underfoot at a station floor point, where it is not plain stone paving (null).
export function stationSurface(x: number, y: number): StationSurface | null {
  for (const s of brief?.surfaces ?? []) if (x >= s.box[0] && x <= s.box[2] && y >= s.box[1] && y <= s.box[3]) return s.kind;
  return null;
}

export function onStationLoaded(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}
