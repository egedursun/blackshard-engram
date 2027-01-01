import { BAR_KIT } from "./bar/moves";
import { neverGame } from "./bar/never";
import type { Kit } from "./types";

// The house bar's counter: its drinks, and Never have I ever played at it with the owner.
export const BAR_KITS: Kit[] = [{ ...BAR_KIT, moves: [...BAR_KIT.moves, neverGame] }];
