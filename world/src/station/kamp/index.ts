import type { Box } from "../../house";
import { station, type Venue } from "../layout";
import { VENUE_SCENES, type VenueLayer } from "../venues";
import { buildKamp, type KampData, type KampFeature } from "./scene";
import { CAMP, STILL, fireParam } from "./fire";

// The camp's scene in its footprint, built from what scripts/venues/kamp.mjs wrote into the station layout: its
// floors and trails (features) and the fire pit's place (the kamp_fire item).
type Generated = { features?: (KampFeature & { venue?: string })[] };

export function kampData(v: Venue): KampData {
  const g = station as unknown as Generated;
  const features = (g.features ?? []).filter((f) => f.venue === v.id);
  const fire = station.items.find((i) => i.room === v.id && i.item === "kamp_fire")?.box ?? null;
  return { features, fire: fire as Box | null, zone: v.box };
}

export function kampScene(v: Venue, options: { reducedMotion?: boolean } = {}): VenueLayer & { setNight(amount: number): void } {
  const scene = buildKamp(kampData(v), options);
  return {
    group: scene.group,
    update: (time) => scene.update(time, CAMP.now()),
    moving: () => scene.moving(),
    setNight: (amount) => scene.setNight(amount),
  };
}

if (typeof window !== "undefined") STILL.fire = fireParam(window.location.search);

VENUE_SCENES.kamp = (v) => kampScene(v, { reducedMotion: typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches });
