// Venue recipes for scripts/station.mjs.
//
// A recipe is `(venue, at) => parts`:
// - venue: { id, kind, box, size: [w, d], gates: [{ side, box }] }, in world metres (house frame, x right, y down).
// - at(localBox): maps a box in venue-local metres (origin at the venue's top-left corner, no rotation) to world metres.
// - parts: any of { walls, obstacles, items, details, features, lights, service, sections }, every box already in world metres.
//   sections: [{ id, box, pending? }]; a pending section gets the station's "coming soon" dressing.
//
// A venue without a recipe is a finished empty shell: floor, edges, gate, lighting and the "coming soon" island.
import { kafe } from "./kafe.mjs";
import { park } from "./park.mjs";

export const RECIPES = { kafe, park };
