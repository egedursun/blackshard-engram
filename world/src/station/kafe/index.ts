import type { Box } from "../../house";
import { station, type Venue } from "../layout";
import { VENUE_SCENES, type VenueLayer } from "../venues";
import { buildKafe, type KafeData, type KafeFeature, type KafeWall } from "./scene";
import type { ServiceEntry } from "./service";

// The café's own scene in the Kafe sokak footprint, built from what scripts/venues/kafe.mjs wrote into the station
// layout for this venue: its building walls, its features (floors, doors, awnings, signs, pendants, passes) and its
// service robots' rails. The café section's box is where the guest counts as being at the café.
type Generated = { features?: (KafeFeature & { venue?: string })[]; service?: (ServiceEntry & { venue?: string })[] };

export function kafeData(v: Venue): KafeData {
  const g = station as unknown as Generated;
  const walls = station.walls.filter((w) => w.venue === v.id && w.kind === "building").map((w) => ({ box: w.box, height: (w as unknown as KafeWall).height, side: w.side }));
  const features = (g.features ?? []).filter((f) => f.venue === v.id);
  const service = (g.service ?? []).filter((s) => s.venue === v.id);
  const zone: Box = v.sections.find((s) => s.id === "kafe")?.box ?? v.box;
  return { walls, features, service, zone };
}

export function kafeScene(v: Venue, options: { reducedMotion?: boolean } = {}): VenueLayer {
  const scene = buildKafe(kafeData(v), options);
  return {
    group: scene.group,
    update: (time, dt, actors) => scene.update(time, dt, actors),
    moving: () => scene.moving(),
    listen: (audio, bank) => scene.listen(audio, bank),
    roots: () => scene.service.roots(),
  };
}

VENUE_SCENES.kafe = (v) => kafeScene(v, { reducedMotion: typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches });
