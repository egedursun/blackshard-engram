import { kafe, type Box, type Recipe } from "../../scripts/venues/kafe.mjs";
import { station } from "../../src/station/layout";
import { useStation } from "../station-setup";

// The café as the station generates it (scripts/station.mjs runs the recipe on the Kafe sokak footprint), with the
// station registered the way the screen does after it loads, so the harness, the sweeps and the gates see the café's
// copies. The recipe output on the same footprint gives the tests the café's features and rails directly.
const venue = station.venues.find((v) => v.id === "kafe")!;

export const FOOTPRINT: Box = venue.box;

export const at = (b: Box): Box => [b[0] + FOOTPRINT[0], b[1] + FOOTPRINT[1], b[2] + FOOTPRINT[0], b[3] + FOOTPRINT[1]];

let installed: Recipe | null = null;

export function recipe(): Recipe {
  return kafe({ id: "kafe", kind: "street", box: FOOTPRINT, size: [FOOTPRINT[2] - FOOTPRINT[0], FOOTPRINT[3] - FOOTPRINT[1]] }, at);
}

export function installKafe(): Recipe {
  if (installed) return installed;
  useStation();
  installed = recipe();
  return installed;
}
