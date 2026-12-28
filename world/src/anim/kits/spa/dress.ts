import { CHANGING } from "../../../items/spa/dims";
import { DRESS_PLACES, WARDROBE_MOVE } from "../private/room";
import type { MoveDef } from "../types";

DRESS_PLACES[CHANGING.item] = {
  work: [CHANGING.pose.x, CHANGING.pose.z],
  door: [CHANGING.wait, CHANGING.out],
  handle: (s) => s.model(CHANGING.handle.x, CHANGING.handle.y, CHANGING.handle.z),
  open: (s) => s.model(CHANGING.handle.openX, CHANGING.handle.y, CHANGING.handle.openZ),
  rod: CHANGING.rod,
  hangerZ: CHANGING.hangerZ,
  garments: CHANGING.garments,
  dressAt: [CHANGING.pose.x, CHANGING.pose.z],
  dropAt: [CHANGING.drop.x, CHANGING.drop.y, CHANGING.drop.z],
  turn: Math.PI,
};

export const wardrobeCabin: MoveDef = {
  ...WARDROBE_MOVE,
  id: "wardrobe.cabin",
  item: CHANGING.item,
  allow: [
    { body: /^(hand|forearm)\.[LR]$/, part: /^changing\.(door|door\.handle|door\.hinge|door\.glass|hook|towel|towels|shelf)$/ },
    { body: /^(foot|shin)\.[LR]$/, part: /^changing\.(sill|floor)$/ },
  ],
};
