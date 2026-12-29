import { kafeSokak, type KafeSokak } from "../../scripts/venues/index.mjs";
import { FOOTPRINT, at } from "../kafe/fixture";
import { useStation } from "../station-setup";

// Kafe sokak as the station generates it, with the restaurant's and the bar's parts and robots, and the station
// registered the way the screen does after it loads.
let installed: KafeSokak | null = null;

export function recipe(): KafeSokak {
  return kafeSokak({ id: "kafe", kind: "street", box: FOOTPRINT, size: [FOOTPRINT[2] - FOOTPRINT[0], FOOTPRINT[3] - FOOTPRINT[1]] }, at);
}

export function installKafeSokak(): KafeSokak {
  if (installed) return installed;
  useStation();
  installed = recipe();
  return installed;
}

export const isPart = (prefix: string) => (e: { id: string }) => e.id.startsWith(prefix);
