import * as THREE from "three";
import { copiesOf } from "../../spots";
import { fadeHeld } from "../private/util";
import { own, show } from "../salon/common";
import type { FxState, Kit, Live, MoveDef } from "../types";
import { dustWork } from "./floor/dust";
import { mopHolding, mopMove } from "./floor/mop";
import { sweepWork } from "./floor/sweep";
import { holding, toolMove, type Work } from "./floor/tooled";
import { windowsWork } from "./floor/windows";

const REACH = { body: /^(hand|forearm)\.[LR]$/, part: /^closet\.(broom|mop|squeegee|bucket|cloth|spray|shelf|floor|hook|rail)/ };
const CROUCH = { body: /^(shin|foot|thigh)\.[LR]$/, part: /^closet\.(plinth|floor|bucket)/ };

function stopSpot(kind: string) {
  return copiesOf(kind)[0];
}

const TOOLED: [Work, string][] = [
  [sweepWork, "closet.broom"],
  [dustWork, "closet.cloth"],
  [windowsWork, "closet.squeegee"],
];

export const FLOOR_MOVES: MoveDef[] = [
  ...TOOLED.map(([w]) => toolMove(w, stopSpot(w.stop), [REACH, CROUCH])),
  mopMove(stopSpot("kitchen_island"), [REACH, CROUCH]),
].map((m) => ({ ...m, frame: fadeHeld(m.frame) }));

export const FLOOR_TIMING = Object.fromEntries(FLOOR_MOVES.map((m) => [m.id, { enter: m.enter, exit: m.exit }]));

export function homeShown(st: FxState): Record<string, number> {
  const out: Record<string, number> = { "closet.broom": 1, "closet.cloth": 1, "closet.squeegee": 1, "closet.mop": 1, "closet.bucket": 1 };
  if (!st.move) return out;
  const phase = st.phase;
  for (const [w, part] of TOOLED) if (st.move === w.id) out[part] = 1 - holding(stopSpot(w.stop), phase, st.t, st.cut);
  if (st.move === "mop") {
    const h = mopHolding(stopSpot("kitchen_island"), phase, st.t, st.cut);
    out["closet.mop"] = 1 - h.mop;
    out["closet.bucket"] = 1 - h.bucket;
  }
  return out;
}

function closetFx(live: Live) {
  const parts = new Map<string, THREE.Object3D>();
  for (const name of ["closet.broom", "closet.cloth", "closet.squeegee", "closet.mop", "closet.bucket"]) {
    const p = live.part(name);
    if (p) parts.set(name, p);
  }
  own([...parts.values()]);
  return (st: FxState) => {
    const shown = homeShown(st);
    for (const [name, p] of parts) show(p, shown[name] > 0.001, shown[name]);
  };
}

export const FLOOR_KITS: Kit[] = [{ kind: "cleaning_closet", moves: FLOOR_MOVES, fx: closetFx }];
