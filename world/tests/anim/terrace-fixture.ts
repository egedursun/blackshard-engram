import * as kits from "../../src/anim/kits";
import { TERRACE_KITS } from "../../src/anim/kits/terrace";
import type { MoveDef } from "../../src/anim/kits/types";
import { useMoves } from "../../src/anim/moves";
import { house } from "../../src/house";
import { TERRACE_DECOR, TERRACE_ITEMS, TERRACE_ROOM, TERRACE_WALLS } from "./terrace-layout";

export function withTerrace(): void {
  if (!house.rooms.teras) {
    house.rooms.teras = TERRACE_ROOM;
    house.doors.push({ room: "teras", side: "üst", a: 48.9, b: 50.4 });
    house.walls.push(...TERRACE_WALLS);
  }
  if (house.items.some((i) => i.room === "teras")) return;
  house.items.push(...TERRACE_ITEMS);
  house.obstacles.push(...TERRACE_DECOR);
  const moves: MoveDef[] = [...kits.MOVES, ...TERRACE_KITS.flatMap((k) => k.moves)];
  const byId = new Map(moves.map((m) => [m.id, m]));
  const byKind = new Map([...kits.KITS, ...TERRACE_KITS].map((k) => [k.kind, k]));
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

withTerrace();
