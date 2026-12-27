import { popcorn, popcornFx } from "./cinema/popcorn";
import { WATCH_MOVES } from "./cinema/seat";
import type { Kit } from "./types";
import "../../fx/props/cinema";

export const KITS: Kit[] = [
  { kind: "cinema_seat", moves: WATCH_MOVES },
  { kind: "popcorn_machine", moves: [popcorn], fx: popcornFx },
];
