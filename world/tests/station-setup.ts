import { stationBrief } from "../src/station";
import { registerStation, stationLoaded } from "../src/station/registry";

// Registers the station (its items, placements and walk blockers) the way the screen does once it has loaded,
// for tests that walk to or act on station items. Call it at the top of a test file.
export function useStation(): void {
  if (!stationLoaded()) registerStation(stationBrief());
}
