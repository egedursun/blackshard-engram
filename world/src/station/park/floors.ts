import type { Box } from "../../house";
import { station } from "../layout";
import type { StationFloor } from "../registry";
import { PARK_DIMS } from "./dims";

// The park's walkable floor tops (PARK_DIMS.floor), for the actor's floor height (anim/spots.ts floorAt): the turf
// over the whole venue, and the loop's lanes, the paths, the plaza, the gate walk, the buffet forecourt and the
// fitness rubber over it, each from the features the recipe wrote (scripts/venues/park.mjs). The pond is not walked on.
// `soft`: rubber and turf, which footsteps sound muffled on; the stone paths sound hard.
const TOPS: Record<string, { top: number; soft: boolean }> = {
  "park yuruyus seridi": { top: PARK_DIMS.floor.walk, soft: true },
  "park kosu seridi": { top: PARK_DIMS.floor.run, soft: true },
  "park giris yolu": { top: PARK_DIMS.floor.path, soft: false },
  "park meydani": { top: PARK_DIMS.floor.path, soft: false },
  "park yolu": { top: PARK_DIMS.floor.path, soft: false },
  "park bufe onu": { top: PARK_DIMS.floor.path, soft: false },
  "park spor zemini": { top: PARK_DIMS.floor.rubber, soft: true },
};

type Feature = { kind: string; name: string; box: Box; venue?: string };

export function parkFloors(): StationFloor[] {
  const v = station.venues.find((x) => x.id === "park");
  if (!v) return [];
  const features = ((station as unknown as { features?: Feature[] }).features ?? []).filter((f) => f.venue === v.id && f.kind === "floor");
  const out: StationFloor[] = [{ box: v.box, top: PARK_DIMS.floor.turf, soft: true }];
  for (const f of features) {
    const kind = TOPS[f.name];
    if (kind === undefined) throw new Error(`no floor top for the park's ${f.name}`);
    out.push({ box: f.box, ...kind });
  }
  return out;
}
