import { readTableClock } from "../../anim/kits/kafe/plan";
import type { Box } from "../../house";
import { station, type Venue } from "../layout";
import { VENUE_SCENES, type VenueLayer } from "../venues";
import { buildKafe, type KafeData, type KafeFeature, type KafeWall } from "./scene";
import type { ServiceEntry } from "./service";
import { buildRestoran, type RestoranData } from "../restoran/scene";
import { buildBarsokak, type BarData } from "../barsokak/scene";
import type { BarEntry } from "../barsokak/service";

// Kafe sokak's scene in its footprint, built from what scripts/venues/kafe.mjs (with restoran.mjs and bar.mjs) wrote
// into the station layout for this venue: each section's building walls, its features (floors, doors, awnings, signs,
// pergolas, passes) and its robots' rails. A section's box is where the guest counts as being in it. The café's walls
// carry no part; the restaurant's and the bar's walls name theirs, and their features and robots carry their prefix.
type Generated = { features?: (KafeFeature & { venue?: string })[]; service?: ((ServiceEntry | BarEntry) & { venue?: string })[] };
type Wall = KafeWall & { part?: string };

function partOf(v: Venue, part: string | null, prefix: string) {
  const g = station as unknown as Generated;
  const walls = station.walls
    .filter((w) => w.venue === v.id && w.kind === "building" && ((w as unknown as Wall).part ?? null) === part)
    .map((w) => ({ box: w.box, height: (w as unknown as KafeWall).height, side: w.side }));
  const features = (g.features ?? []).filter((f) => f.venue === v.id && f.name.startsWith(prefix));
  const service = (g.service ?? []).filter((s) => s.venue === v.id && s.id.startsWith(`${prefix}_`));
  const zone: Box = v.sections.find((s) => s.id === (part ?? "kafe"))?.box ?? v.box;
  return { walls, features, service, zone };
}

export function kafeData(v: Venue): KafeData {
  return partOf(v, null, "kafe") as KafeData;
}

export function restoranData(v: Venue): RestoranData {
  return partOf(v, "restoran", "restoran") as RestoranData;
}

export function barData(v: Venue): BarData {
  return partOf(v, "bar", "bar") as BarData;
}

export function kafeScene(v: Venue, options: { reducedMotion?: boolean } = {}): VenueLayer {
  const scene = buildKafe(kafeData(v), options);
  const restoran = buildRestoran(restoranData(v), options);
  const bar = buildBarsokak(barData(v), options);
  scene.group.add(restoran.group, bar.group);
  return {
    group: scene.group,
    // One seats' clock per frame for the three sections' robots, so none of them lags or leads the guests.
    update: (time, dt, actors) => {
      const clock = readTableClock(time);
      scene.update(time, dt, actors, clock);
      restoran.update(time, dt, actors, clock);
      bar.update(time, dt, actors, clock);
    },
    moving: () => scene.moving() || restoran.moving() || bar.moving(),
    listen: (audio, bank) => {
      scene.listen(audio, bank);
      restoran.listen(audio, bank);
      bar.listen(audio, bank);
    },
    roots: () => [...scene.service.roots(), ...restoran.service.roots(), ...bar.service.roots()],
  };
}

VENUE_SCENES.kafe = (v) => kafeScene(v, { reducedMotion: typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches });
