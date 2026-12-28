import { gauges, panelFx, plantWalk, powerCheck, recyclerFx, scrubberFilter, scrubberFx, tankCheck } from "./plant/moves";
import type { Kit } from "./types";

export const KITS: Kit[] = [
  { kind: "control_console", moves: [gauges] },
  { kind: "water_recycler", moves: [plantWalk, tankCheck], fx: recyclerFx },
  { kind: "oxygen_scrubber", moves: [scrubberFilter], fx: scrubberFx },
  { kind: "power_panel", moves: [powerCheck], fx: panelFx },
];
