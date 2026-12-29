import type { FxUpdate, Kit, Live, MoveDef } from "./types";
import * as buffet from "./park/buffet";
import * as calm from "./park/calm";
import * as exercise from "./park/exercise";

// The park's moves (scripts/venues/park.mjs places their items). Three groups, one file each:
// - exercise.ts: the walking lap, the running lap, the pull-up bar, the parallel bars and the stretching rail;
// - buffet.ts: the picnic and the thermos, both packed by the buffet robot at the kiosk;
// - calm.ts: the bench, the lawn, reading, sketching, music on headphones, yoga, meditation and the pond jetty.
// One kit per item kind: every group's moves for that kind, and every group's fx for it run together.
export type ParkGroup = { MOVES: MoveDef[]; FX: Record<string, (live: Live) => FxUpdate> };

const GROUPS: ParkGroup[] = [exercise, buffet, calm];

function kitsOf(groups: ParkGroup[]): Kit[] {
  const kinds = new Map<string, Kit>();
  for (const g of groups)
    for (const m of g.MOVES) {
      const kind = m.item!;
      const k = kinds.get(kind) ?? { kind, moves: [] };
      k.moves.push(m);
      kinds.set(kind, k);
    }
  for (const k of kinds.values()) {
    const fx = groups.flatMap((g) => (g.FX[k.kind] ? [g.FX[k.kind]] : []));
    if (fx.length)
      k.fx = (live) => {
        const all = fx.map((f) => f(live));
        return (st) => {
          for (const f of all) f(st);
        };
      };
  }
  return [...kinds.values()];
}

export const KITS: Kit[] = kitsOf(GROUPS);
