import { readTableClock } from "../../anim/kits/kafe/plan";
import type { Box } from "../../house";
import { station, type Venue } from "../layout";
import { VENUE_SCENES, type VenueLayer } from "../venues";
import { doorwayActors, passThroughDoors } from "../../scene/doorway";
import { DoorSound } from "../venues/door-sound";
import { venueDoors, type DoorSpec } from "../venues/doors";
import { buildKafe, KAFE_LEAVES, SHELL, type KafeData, type KafeFeature, type KafeWall } from "./scene";
import type { ServiceEntry } from "./service";
import { buildRestoran, RESTORAN_LEAF, RESTORAN_SHELL, type RestoranData } from "../restoran/scene";
import { BAR_LEAF, BAR_SHELL, buildBarsokak, type BarData } from "../barsokak/scene";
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

// Every doorway of Kafe sokak gets sliding leaves on the station's door rule: the café's shopfront and WC, the
// restaurant's front and garden doors and the bar's front door. The leaves run under the frame's head along the wall: inside at the
// restaurant's and the bar's fronts, on the garden side at the restaurant's garden door, on the terrace side at the café (its window planters line the inside), on the hall side at
// the WC.
const LEAF_TOP = 0.06;
const WC_HEAD = 2.1;
export function kafeDoorSpecs(v: Venue): DoorSpec[] {
  const out: DoorSpec[] = [];
  for (const f of [...kafeData(v).features, ...restoranData(v).features, ...barData(v).features].filter((x) => x.kind === "door")) {
    if (f.name === "kafe wc kapi") out.push({ name: f.name, box: f.box, height: WC_HEAD - LEAF_TOP, leaves: 1, face: 1, slide: -1, leaf: KAFE_LEAVES.wc });
    else if (f.name === "kafe kapi") out.push({ name: f.name, box: f.box, height: SHELL.head - LEAF_TOP, leaves: 2, face: 1, leaf: KAFE_LEAVES.front });
    else if (f.name === "restoran bahce kapisi") out.push({ name: f.name, box: f.box, height: RESTORAN_SHELL.head - LEAF_TOP, leaves: 2, face: 1, leaf: RESTORAN_LEAF });
    else if (f.name.startsWith("restoran")) out.push({ name: f.name, box: f.box, height: RESTORAN_SHELL.head - LEAF_TOP, leaves: 2, face: -1, leaf: RESTORAN_LEAF });
    else if (f.name.startsWith("bar")) out.push({ name: f.name, box: f.box, height: BAR_SHELL.head - LEAF_TOP, leaves: 2, face: -1, leaf: BAR_LEAF });
  }
  return out;
}

export function kafeScene(v: Venue, options: { reducedMotion?: boolean } = {}): VenueLayer {
  const scene = buildKafe(kafeData(v), options);
  const restoran = buildRestoran(restoranData(v), options);
  const bar = buildBarsokak(barData(v), options);
  const doors = venueDoors(kafeDoorSpecs(v), { still: options.reducedMotion });
  scene.group.add(restoran.group, bar.group);
  const roots = () => [...scene.service.roots(), ...restoran.service.roots(), ...bar.service.roots()];
  // The robots open the doors like the engram does, the house's way (scene/doorway.ts).
  passThroughDoors("kafe-sokak", roots);
  let doorSound: DoorSound | null = null;
  return {
    group: scene.group,
    // One seats' clock per frame for the three sections' robots, so none of them lags or leads the guests.
    update: (time, dt, actors) => {
      const clock = readTableClock(time);
      scene.update(time, dt, actors, clock);
      restoran.update(time, dt, actors, clock);
      bar.update(time, dt, actors, clock);
      doors.update(dt, doorwayActors(actors));
      doorSound?.update(doors.doors(), time);
    },
    moving: () => scene.moving() || restoran.moving() || bar.moving() || doors.moving(),
    listen: (audio, bank) => {
      scene.listen(audio, bank);
      restoran.listen(audio, bank);
      bar.listen(audio, bank);
      doorSound = new DoorSound(audio, bank);
    },
    roots,
    doors: () => doors.doors(),
    leaves: () => doors.leaves(),
    sliding: doors,
  };
}

VENUE_SCENES.kafe = (v) => kafeScene(v, { reducedMotion: typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches });
