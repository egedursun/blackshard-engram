import type { Kit } from "./types";
import { chess, chessFx } from "./corridor/chess";
import { boardFx, boardGame } from "./corridor/board";
import type { Live } from "./types";

function tableFx(live: Live) {
  const pastime = chessFx(live);
  const game = boardFx(live);
  return (st: Parameters<typeof pastime>[0]) => {
    pastime(st);
    game(st);
  };
}
import { SEAT_FX, bench, garden, windowSeat } from "./corridor/seats";
import { STANDING_FX, consoleMove, gallery, planet, planter, sculpture, showcase, waterWall } from "./corridor/standing";

export const KITS: Kit[] = [
  { kind: "gallery", moves: [gallery], fx: STANDING_FX.gallery },
  { kind: "showcase", moves: [showcase], fx: STANDING_FX.showcase },
  { kind: "water_wall", moves: [waterWall], fx: STANDING_FX.water_wall },
  { kind: "planet_model", moves: [planet], fx: STANDING_FX.planet_model },
  { kind: "console", moves: [consoleMove], fx: STANDING_FX.console },
  { kind: "planter", moves: [planter], fx: STANDING_FX.planter },
  { kind: "view_sculpture", moves: [sculpture] },
  { kind: "bench", moves: [bench] },
  { kind: "window_seat", moves: [windowSeat], fx: SEAT_FX.window_seat },
  { kind: "garden_bench", moves: [garden] },
  { kind: "chess_table", moves: [chess, boardGame], fx: tableFx },
];
