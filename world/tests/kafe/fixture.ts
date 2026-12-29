import { kafe, type Box, type Recipe } from "../../scripts/venues/kafe.mjs";
import { house } from "../../src/house";
import { DECOR_MODELS, ITEM_MODELS } from "../../src/items/catalog";
import { DECOR, ITEMS } from "../../src/station/kafe/models";

// The café on the Kafe sokak footprint the station map gives it (world metres), installed into the test's house
// layout so the animation harness, the sweeps and the gates see the café copies like house copies.
export const FOOTPRINT: Box = [-3.733, -43.73, 31.785, -8.212];

export const at = (b: Box): Box => [b[0] + FOOTPRINT[0], b[1] + FOOTPRINT[1], b[2] + FOOTPRINT[0], b[3] + FOOTPRINT[1]];

let installed: Recipe | null = null;

export function recipe(): Recipe {
  return kafe({ id: "kafe", kind: "street", box: FOOTPRINT, size: [FOOTPRINT[2] - FOOTPRINT[0], FOOTPRINT[3] - FOOTPRINT[1]] }, at);
}

export function installKafe(): Recipe {
  if (installed) return installed;
  const out = recipe();
  Object.assign(ITEM_MODELS, ITEMS);
  Object.assign(DECOR_MODELS, DECOR);
  house.items.push(...out.items);
  house.obstacles.push(...out.obstacles.map((o) => ({ name: o.name, box: o.box })));
  installed = out;
  return out;
}
