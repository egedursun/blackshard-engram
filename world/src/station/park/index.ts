import * as THREE from "three";
import { passThroughDoors } from "../../scene/doorway";
import type { Venue } from "../layout";
import { VENUE_SCENES, type VenueLayer } from "../venues";
import { buildBuffet } from "./buffet";
import { buildCalmStock } from "./calm";
import { buildParkScene } from "./scene";

// The park's own scene in its pavilion, from what scripts/venues/park.mjs wrote into the station layout:
// - scene.ts: the floors (running loop, paths, plaza, fitness floor, buffet forecourt) and the pond's water;
// - buffet.ts: the buffet robot in the kiosk, which packs the picnic basket and the thermos;
// - calm.ts: the book exchange's books and sketchbooks and the mat rack's rolls the calm moves take and put back.
export function parkScene(v: Venue, options: { reducedMotion?: boolean } = {}): VenueLayer {
  const parts: VenueLayer[] = [buildParkScene(v, options), buildBuffet(v, options), buildCalmStock(v)];
  const group = new THREE.Group();
  group.name = "park";
  for (const p of parts) group.add(p.group);
  const roots = () => parts.flatMap((p) => p.roots?.() ?? []);
  // The park's robots open any door they come to, as the house's do. The park has no door leaves today (its gate is an
  // open frame, and the buffet robot never leaves its kiosk), so this only keeps a future door honest.
  passThroughDoors("park", roots);
  return {
    group,
    update: (time, dt, actors) => {
      for (const p of parts) p.update?.(time, dt, actors);
    },
    moving: (seen) => parts.some((p) => p.moving?.(seen) ?? false),
    listen: (audio, bank) => {
      for (const p of parts) p.listen?.(audio, bank);
    },
    roots,
  };
}

VENUE_SCENES.park = (v) => parkScene(v, { reducedMotion: typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches });
