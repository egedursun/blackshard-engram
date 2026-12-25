import * as kits from "../../src/anim/kits";
import { GREENHOUSE_KITS } from "../../src/anim/kits/greenhouse";
import type { MoveDef } from "../../src/anim/kits/types";
import { useMoves } from "../../src/anim/moves";
import { house } from "../../src/house";
import { GREENHOUSE_ROOM_ID, greenhouseDecor, greenhouseDoors, greenhouseItems, greenhouseRoom, greenhouseWalls } from "./greenhouse-layout";

let placed = false;

export function withGreenhouse(): void {
  if (placed) return;
  if (house.rooms[GREENHOUSE_ROOM_ID]) throw new Error("the greenhouse room is in the layout: place the kit there and drop this fixture");
  placed = true;
  house.rooms[GREENHOUSE_ROOM_ID] = greenhouseRoom();
  house.doors.push(...greenhouseDoors());
  house.walls.push(...greenhouseWalls());
  house.items.push(...greenhouseItems());
  house.obstacles.push(...greenhouseDecor());
  const moves: MoveDef[] = [...kits.MOVES, ...GREENHOUSE_KITS.flatMap((k) => k.moves)];
  const byId = new Map(moves.map((m) => [m.id, m]));
  const byKind = new Map([...kits.KITS, ...GREENHOUSE_KITS].map((k) => [k.kind, k]));
  useMoves({
    MOVES: moves,
    HANDOFF: kits.HANDOFF,
    move: (id) => {
      const m = byId.get(id);
      if (!m) throw new Error(`no move: ${id}`);
      return m;
    },
    hasMove: (id) => byId.has(id),
    kitOf: (kind) => byKind.get(kind),
  });
}

withGreenhouse();
