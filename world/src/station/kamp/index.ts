import type { Box } from "../../house";
import { station, type Venue } from "../layout";
import { VENUE_SCENES, type VenueLayer } from "../venues";
import { buildKamp, type KampData, type KampFeature } from "./scene";
import { CAMP, STILL, fireAt, fireParam } from "./fire";
import type { Flaps } from "./flaps";
import { stationPlacements } from "../registry";
import { CampFireSound } from "./sound";

// The camp's scene in its footprint, built from what scripts/venues/kamp.mjs wrote into the station layout: its
// floors and trails (features) and the fire pit's place (the kamp_fire item).
type Generated = { features?: (KampFeature & { venue?: string })[] };

export function kampData(v: Venue): KampData {
  const g = station as unknown as Generated;
  const features = (g.features ?? []).filter((f) => f.venue === v.id);
  const fire = station.items.find((i) => i.room === v.id && i.item === "kamp_fire")?.box ?? null;
  return { features, fire: fire as Box | null, zone: v.box };
}

export function kampScene(v: Venue, options: { reducedMotion?: boolean } = {}): VenueLayer & { setNight(amount: number): void; flaps: Flaps } {
  // The tents' door flaps open for the doorway actors the station is updated with (main.ts: doorwayActors).
  const tents = stationPlacements().filter((p) => p.kind === "kamp_tent" && station.items.some((i) => i.id === p.id && i.room === v.id));
  const data = kampData(v);
  const scene = buildKamp({ ...data, tents }, options);
  const flaps = scene.flaps;
  // The fire's crackle at the pit (station/kamp/sound.ts), once the screen has sound.
  let sound: CampFireSound | null = null;
  const pit = data.fire ? { x: (data.fire[0] + data.fire[2]) / 2, z: (data.fire[1] + data.fire[3]) / 2 } : null;
  return {
    group: scene.group,
    flaps,
    update: (time, dt, actors) => {
      const now = CAMP.now();
      scene.update(time, now);
      flaps.update(dt, actors, options.reducedMotion);
      sound?.update(fireAt(now), time);
    },
    moving: () => scene.moving() || flaps.moving(),
    setNight: (amount) => scene.setNight(amount),
    listen(audio, bank) {
      if (pit) sound ??= new CampFireSound(audio, bank, pit);
    },
  };
}

if (typeof window !== "undefined") STILL.fire = fireParam(window.location.search);

VENUE_SCENES.kamp = (v) => kampScene(v, { reducedMotion: typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches });
