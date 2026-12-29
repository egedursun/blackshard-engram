import { headingOf } from "../../path";
import { station } from "../../../station/layout";
import type { FxUpdate, Live, MoveDef } from "../types";
import { PULL, pullFrame } from "../private/gym";
import { DIPS_MOVE, STRETCH_MOVE } from "./exercise-bars";
import { RUN_LAP, WALK_LAP, lapMove, type Place } from "./exercise-lap";

// The park's exercise moves (scripts/venues/park.mjs places their items):
// - park_walk: a stroll of one lap a loop on the loop's outer walking lane, from the trail board (a pastime);
// - exercise.park_run: laps on the inner running lane, from the start post;
// - exercise.park_pull_up, exercise.park_dips, exercise.park_stretch: the fitness corner's bar, parallel bars and
//   stretching rails.

// The one copy of an item kind in the station layout, as the lap needs it (the move's timings are fixed at load).
function placeOf(kind: string): Place {
  const i = station.items.find((x) => x.item === kind);
  if (!i) throw new Error(`the park has no ${kind}`);
  const stand = { x: i.stand[0], y: i.stand[1] };
  const lookAt = { x: i.look[0], y: i.look[1] };
  return { id: i.id, stand, lookAt, look: headingOf(lookAt.x - stand.x, lookAt.y - stand.y) };
}

// The exits are the longest halt from anywhere on the lap plus the breather; park-exercise.test.ts keeps them equal
// to exitSeconds.
export const LAP_EXIT = { walk: 4.1, run: 4.5 };

export const MOVES: MoveDef[] = [
  lapMove(WALK_LAP, "park_trail", "idle_time", placeOf("park_trail"), LAP_EXIT.walk),
  lapMove(RUN_LAP, "park_track", "activity", placeOf("park_track"), LAP_EXIT.run),
  // The park bar is built to the house bar's height and depth (PARK_DIMS.pullUp), so the house pull-up works on it.
  { id: "exercise.park_pull_up", group: "activity", item: "park_pull_up_bar", held: null, enter: PULL.enter, loop: PULL.loop, exit: PULL.exit, facing: "pose", exitBlend: 0.02, allow: [{ body: /^hand\./, part: /^pullup\.(bar|grip)$/ }], frame: pullFrame },
  DIPS_MOVE,
  STRETCH_MOVE,
];

export const FX: Record<string, (live: Live) => FxUpdate> = {};
