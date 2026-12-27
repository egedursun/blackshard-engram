import { bowlingFx } from "./bowling/fx";
import { bowlingMove } from "./bowling/moves";
import type { Kit } from "./types";
import "../../fx/props/bowling";

export const KITS: Kit[] = [{ kind: "bowling_lane", moves: [bowlingMove], fx: bowlingFx }];
