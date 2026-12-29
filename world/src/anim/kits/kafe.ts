import { chairAt, placeChair } from "./seat";
import { spot } from "../spots";
import { KAFE_DRINKS, KAFE_MEALS, deskStop } from "./kafe/guest";
import { KAFE_TABLE, SERVE, TABLE_STATES, kafeMove } from "./kafe/plan";
import { kafePlan } from "./kafe/table";
import type { FxState, Kit, Live } from "./types";

// The café guest table: the order moves, the guest chair pulled and tucked like the house dining chair, and the
// table's state published for the café service robots (station/kafe/service.ts).
function tableFx(live: Live) {
  const s = spot(live.id);
  const plan = kafePlan(s);
  return (st: FxState) => {
    TABLE_STATES.set(live.id, st);
    const used = kafeMove(st.move) && st.phase !== "idle";
    const at = used ? chairAt(plan, st.phase as "enter" | "loop" | "exit", st.t, SERVE.sit, SERVE.exit, { cut: st.cut, stopped: deskStop(st.stopped) }) : plan.tucked;
    placeChair(live, 0, at);
  };
}

export const KAFE_KITS: Kit[] = [{ kind: KAFE_TABLE, moves: [...KAFE_MEALS, ...KAFE_DRINKS], fx: tableFx }];

export const KITS: Kit[] = KAFE_KITS;
