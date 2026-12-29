import { house } from "../house";
import { DECOR_MODELS, ITEM_MODELS, WALK_IN, pieces } from "../items/catalog";
import { placeItem, placeObstacle } from "../items/place";
import type { Placement } from "../items/spec";
import type { Piece } from "../scene/instancer";
import { station } from "./layout";
import { GROUPS } from "./models";
import { parkFloors } from "./park/floors";
import { onStationFloor, registerStation, type StationBrief } from "./registry";
import { buildStationScene, type StationScene } from "./scene";
import { VENUE_SCENES, type VenueLayer } from "./venues";
import { doorLeaves } from "./venues/doors";
import "./kafe";
import "./kamp";
import "./galeri";
import { StationWalls } from "./ghostwalls";
import "./park";
import type { AudioEngine } from "../audio/engine";
import type { SoundBank } from "../sfx/bank";

// Placement indices for station pieces start past every house item and obstacle, so ids never collide.
export const STATION_INDEX = 100_000;

export function registerModels(): void {
  for (const g of GROUPS) {
    Object.assign(ITEM_MODELS, g.ITEMS);
    Object.assign(DECOR_MODELS, g.DECOR);
  }
}

/// Station dressing and venue items placed like the house's, each piece turned to face its `face`.
export function stationPlacements(): Placement[] {
  registerModels();
  const seen = new Map<string, number>();
  const out: Placement[] = [];
  station.obstacles.forEach((o, k) => {
    const spec = DECOR_MODELS[o.name];
    if (!spec) return;
    const n = seen.get(o.name) ?? 0;
    seen.set(o.name, n + 1);
    out.push(placeObstacle(o, { ...spec, front: o.face }, STATION_INDEX + k, n));
  });
  station.items.forEach((i, k) => {
    const spec = ITEM_MODELS[i.item];
    if (spec) out.push(placeItem(i, spec, house.items.length + STATION_INDEX + k));
  });
  return out;
}

export type StationLayer = StationScene & {
  placements: Placement[];
  pieces: Piece[];
  venues: VenueLayer[];
  walls: StationWalls;
  outside(p: { x: number; y: number }): boolean;
  listen(audio: AudioEngine, bank: SoundBank): void;
  redraw(ask: () => void): void;
};

/// Loads the station: registers its models, placements and walk blockers, and builds its floor, hull, roads and airlock.
/// What the rest of the screen needs to know about the station: its outline, items, placements and walk blockers.
export function stationBrief(placements: Placement[] = stationPlacements()): StationBrief {
  const blockers = [...station.walls.map((w) => w.box), ...station.obstacles.map((o) => o.box), ...station.items.filter((i) => !WALK_IN.has(i.item)).map((i) => i.box)];
  return { hull: station.hull, site: station.site, items: station.items, placements, blockers, floors: parkFloors() };
}

export function loadStation(options: { reducedMotion?: boolean } = {}): StationLayer {
  const placements = stationPlacements();
  registerStation(stationBrief(placements));
  const scene = buildStationScene(options);
  const venues = station.venues.flatMap((v) => (VENUE_SCENES[v.id] ? [VENUE_SCENES[v.id](v)] : []));
  for (const v of venues) scene.group.add(v.group);
  // Every venue's door leaves, drawn together: a draw per material for all the station's doors.
  const doors = doorLeaves(venues.flatMap((v) => (v.sliding ? [v.sliding] : [])));
  scene.group.add(doors.group);
  // Every wall, partition, frame and kerb of the station and of every venue's scene ghosts like house furniture when it
  // stands between the camera and the engram (ghostwalls.ts).
  const walls = new StationWalls(scene.group);
  let heard = false;
  return {
    ...scene,
    placements,
    pieces: pieces(placements),
    venues,
    walls,
    // Out of the house: on the station's floor or in the airlock's bridge.
    outside: (p) => onStationFloor(p) || (p.x >= station.airlock.bridge[0] && p.x <= station.airlock.bridge[2] && p.y >= station.airlock.bridge[1] && p.y <= station.airlock.bridge[3]),
    update(time, dt, actors) {
      scene.update(time, dt, actors);
      for (const v of venues) v.update?.(time, dt, actors);
      // Sliding leaves are ghosted where they stand now.
      for (const m of doors.update()) walls.moved(m);
    },
    setNight(amount) {
      scene.setNight(amount);
      for (const v of venues) v.setNight?.(amount);
    },
    moving: (seen) => scene.moving(seen) || venues.some((v) => v.moving?.(seen) ?? false),
    listen(audio, bank) {
      if (heard) return;
      heard = true;
      for (const v of venues) v.listen?.(audio, bank);
    },
    redraw(ask) {
      for (const v of venues) v.redraw?.(ask);
    },
  };
}
