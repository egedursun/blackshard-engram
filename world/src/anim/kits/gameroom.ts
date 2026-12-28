import { ARCADE_KITS } from "./gameroom/arcade";
import { CONSOLE_KITS } from "./gameroom/console";
import { DARTS_KITS } from "./gameroom/darts";
import { withDartsGame } from "./gameroom/darts-game";
import { FOOSBALL_KITS } from "./gameroom/foosball";
import { GO_KITS } from "./gameroom/go";
import { PINBALL_KITS } from "./gameroom/pinball";
import { POOL_KITS } from "./gameroom/pool";
import { withPoolGame } from "./gameroom/pool-game";
import { TENNIS_KITS } from "./gameroom/tennis";
import type { Kit } from "./types";

export const GAMEROOM_KITS: Kit[] = [...CONSOLE_KITS, ...ARCADE_KITS, ...PINBALL_KITS, ...DARTS_KITS.map(withDartsGame), ...POOL_KITS.map(withPoolGame), ...TENNIS_KITS, ...FOOSBALL_KITS, ...GO_KITS];

export const KITS: Kit[] = GAMEROOM_KITS;
