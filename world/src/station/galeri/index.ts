import type { Box } from "../../house";
import { station, type Venue } from "../layout";
import { VENUE_SCENES, type VenueLayer } from "../venues";
import { buildGaleri, type GaleriData, type GaleriFeature, type GaleriScene, type GaleriWall } from "./scene";
import type { DrawingsOptions } from "./drawings";

// The gallery's scene in its footprint, built from what scripts/venues/galeri.mjs wrote into the station layout:
// the hall's walls, its floors, doors, sign, the sculptures' pads and the drawings wall's slots and card. No robots
// work here, so it has no roots for the snap log.
type Generated = { features?: (GaleriFeature & { venue?: string })[] };

export function galeriData(v: Venue): GaleriData {
  const g = station as unknown as Generated;
  const walls = station.walls
    .filter((w) => w.venue === v.id && w.kind === "building")
    .map((w) => ({ box: w.box, height: (w as unknown as GaleriWall).height, side: w.side }));
  const features = (g.features ?? []).filter((f) => f.venue === v.id);
  const zone: Box = v.box;
  return { walls, features, zone };
}

export function galeriScene(v: Venue, options: { reducedMotion?: boolean } & DrawingsOptions = {}): VenueLayer & { scene: GaleriScene } {
  const scene = buildGaleri(galeriData(v), options);
  return {
    scene,
    group: scene.group,
    update: (time, dt, actors) => scene.update(time, dt, actors),
    moving: (seen) => scene.moving(seen),
    listen: (audio, bank) => scene.listen(audio, bank),
    redraw: (ask) => scene.drawings.redraw(ask),
    doors: () => scene.doors.doors(),
    leaves: () => scene.doors.leaves(),
    sliding: scene.doors,
  };
}

VENUE_SCENES.galeri = (v) => galeriScene(v, { reducedMotion: typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches });
