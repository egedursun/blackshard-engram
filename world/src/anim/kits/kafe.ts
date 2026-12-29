import { chairAt, placeChair } from "./seat";
import { spot } from "../spots";
import { KAFE_DRINKS, KAFE_MEALS, RESTORAN_DRINKS, RESTORAN_MEALS, cutChair, deskStop, seatedCut } from "./kafe/guest";
import { KAFE_TABLE, RESTORAN_SERVED, SERVE, TABLE_CLOCK, TABLE_STATES, servedMove } from "./kafe/plan";
import { kafePlan } from "./kafe/table";
import type { FxState, Kit, Live } from "./types";

// The café and restaurant guest tables: the order moves, the guest chair pulled and tucked like the house dining
// chair, and the table's state published for the service robots (station/kafe/service.ts).
function tableFx(live: Live) {
  const s = spot(live.id);
  const plan = kafePlan(s);
  return (st: FxState) => {
    if (!live.detached) {
      TABLE_STATES.set(live.id, st);
      TABLE_CLOCK.time = st.time;
      TABLE_CLOCK.frame = TABLE_CLOCK.now;
    }
    const used = servedMove(st.move) && st.phase !== "idle";
    const at = !used
      ? plan.tucked
      : st.phase === "exit" && seatedCut(st.cut, st.stopped)
        ? cutChair(plan, Math.min(1, st.t / SERVE.exit))
        : chairAt(plan, st.phase as "enter" | "loop" | "exit", st.t, SERVE.sit, SERVE.exit, { cut: st.cut, stopped: deskStop(st.stopped) });
    placeChair(live, 0, at);
  };
}

export const KAFE_KITS: Kit[] = [{ kind: KAFE_TABLE, moves: [...KAFE_MEALS, ...KAFE_DRINKS], fx: tableFx }];

export const RESTORAN_KITS: Kit[] = [{ kind: RESTORAN_SERVED.item, moves: [...RESTORAN_MEALS, ...RESTORAN_DRINKS], fx: tableFx }];

export const KITS: Kit[] = [...KAFE_KITS, ...RESTORAN_KITS];
