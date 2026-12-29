import { addThermosCups } from "../../../fx/props/park";
import { SERVED } from "../../../items/meals";
import type { FxState, FxUpdate, Live, MoveDef } from "../types";
import { BENCH, PICNIC, THERMOS_BEVERAGES } from "./buffet-plan";
import { picnicMoveDef } from "./buffet-picnic";
import { thermosMoveDef } from "./buffet-thermos";
import { notePark } from "./states";

// The park buffet's moves (DISARI.md "Park"): the picnic for the hunger need, the thermos for the thirst need, both
// packed by the buffet robot at the kiosk (station/park/buffet.ts) and fetched from its counter. Every meal of the
// house menu (the café's list) is a picnic; the thermos holds the hot teas and black coffees of THERMOS_DRINKS.
// - buffet-plan.ts: the ids, the timeline, the robot's and the engram's beats (no scene imports);
// - buffet-kiosk.ts: the kiosk's places and the basket and thermos as props in any state;
// - buffet-robot.ts: the buffet robot's prep and return, pure functions of the order's clock;
// - buffet-trip.ts: the kiosk end and the way, shared by both moves, and the cut;
// - buffet-ground.ts, buffet-eat.ts, buffet-picnic.ts: the blanket, sitting on it and eating there;
// - buffet-thermos.ts: the bench, the cup and the pour.

addThermosCups(THERMOS_BEVERAGES);

export const PICNIC_MOVES: MoveDef[] = SERVED.map(picnicMoveDef);

export const THERMOS_MOVES: MoveDef[] = THERMOS_BEVERAGES.map(thermosMoveDef);

export const MOVES: MoveDef[] = [...PICNIC_MOVES, ...THERMOS_MOVES];

// The picnic place's and the bench's live state, published for the buffet robot's layer (anim/kits/park/states.ts):
// every state, so the layer also sees a buffet move end.
function publish(live: Live): FxUpdate {
  return (st: FxState) => {
    if (!live.detached) notePark(live.id, st);
  };
}

export const FX: Record<string, (live: Live) => FxUpdate> = { [PICNIC]: publish, [BENCH]: publish };
