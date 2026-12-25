import * as kits from "../../src/anim/kits";
import { BAR_KITS } from "../../src/anim/kits/bar";
import type { MoveDef } from "../../src/anim/kits/types";
import { useMoves } from "../../src/anim/moves";
import { house } from "../../src/house";
import { BAR_DECOR, BAR_DOOR, BAR_ITEMS, BAR_ROOM, BAR_WALLS } from "./bar-layout";

export function withBar(): void {
  if (house.rooms.bar) return;
  house.rooms.bar = BAR_ROOM;
  house.doors.push(BAR_DOOR);
  house.walls.push(...BAR_WALLS);
  house.items.push(...BAR_ITEMS);
  house.obstacles.push(...BAR_DECOR);
  const moves: MoveDef[] = [...kits.MOVES, ...BAR_KITS.flatMap((k) => k.moves)];
  const byId = new Map(moves.map((m) => [m.id, m]));
  const byKind = new Map([...kits.KITS, ...BAR_KITS].map((k) => [k.kind, k]));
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

withBar();
