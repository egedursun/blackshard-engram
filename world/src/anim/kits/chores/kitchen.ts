import * as THREE from "three";
import { SINK } from "../../../items/chores";
import { buildModel, itemPlacements, placed } from "../../../items/catalog";
import type { Placement } from "../../../items/spec";
import { copiesOf } from "../../spots";
import { smooth } from "../kit";
import { own, show } from "../salon/common";
import { fadeHeld } from "../private/util";
import type { FxState, Kit, Live } from "../types";
import { DISHES, DISHES_ENTER, DISHES_EXIT, DISHES_LOOP, dishInHand, dishesFrame } from "./kitchen/dishes";
import { TRASH, TRASH_BAG_OUT, TRASH_ENTER, TRASH_EXIT, TRASH_FRESH, TRASH_SPARE, exitLid, flapAngle, lidAngle, trashFrame } from "./kitchen/trash";
import { WIPE, WIPE_ENTER, WIPE_EXIT, spongeHeldInWipe, wipeFrame } from "./kitchen/wipe";

const CUT_FADE = 0.7;

export type SinkShown = { sponge: number; dishes: number };

function dishesPlaced(st: FxState): number {
  const m = DISHES.loopMarks;
  if (st.phase === "loop") return st.cycle + (st.t >= m[6] ? 1 : 0);
  if (st.phase === "exit") {
    const s = st.stopped;
    if (!s || s.phase !== "loop") return 0;
    const done = st.cycle + (s.t >= m[6] ? 1 : 0);
    if (st.cut) return done;
    return done + (dishInHand(s.t) && st.t >= DISHES.exitMarks[1] ? 1 : 0);
  }
  return 0;
}

export function sinkShown(st: FxState): SinkShown {
  const idle: SinkShown = { sponge: 1, dishes: 0 };
  if (st.phase === "idle") return idle;
  if (st.move === "dishes") {
    const pick = DISHES.enterMarks[1] + 0.95 * (DISHES.enterMarks[2] - DISHES.enterMarks[1]);
    const back = DISHES.exitMarks[1] + 0.6 * (DISHES.exitMarks[2] - DISHES.exitMarks[1]);
    const dishes = Math.min(SINK.rack.slots, dishesPlaced(st));
    if (st.phase === "enter") return { sponge: st.t < pick ? 1 : 0, dishes: 0 };
    if (st.phase === "loop") return { sponge: 0, dishes };
    if (st.cut) return { sponge: st.stopped?.phase === "enter" && st.stopped.t < pick ? 1 : smooth(st.k / CUT_FADE), dishes };
    return { sponge: st.t >= back ? 1 : 0, dishes };
  }
  if (st.move === "wipe_table") {
    const held = spongeHeldInWipe(st.phase, st.t, st.cut, st.stopped);
    if (st.phase === "exit" && st.cut && held) return { sponge: smooth(st.k / CUT_FADE), dishes: 0 };
    return { sponge: held ? 0 : 1, dishes: 0 };
  }
  return idle;
}

export type BinShown = { lid: number; bag: boolean; spare: boolean; flap: number };

export function binShown(st: FxState): BinShown {
  const idle: BinShown = { lid: 0, bag: true, spare: true, flap: 0 };
  if (st.move !== "trash" || st.phase === "idle") return idle;
  if (st.phase === "enter") return { lid: lidAngle(st.t), bag: st.t < TRASH_BAG_OUT || st.t >= TRASH_FRESH, spare: st.t < TRASH_SPARE, flap: flapAngle(st.t) };
  if (st.phase === "loop") return { lid: TRASH.lid, bag: true, spare: false, flap: 0 };
  if (!st.cut) return { lid: exitLid(st.t), bag: true, spare: false, flap: 0 };
  const s = st.stopped;
  const at = s?.phase === "enter" ? s.t : s?.phase === "loop" ? TRASH_ENTER : TRASH_ENTER + 1;
  const before = s?.phase === "enter" ? binShown({ ...st, phase: "enter", t: at, cut: false }) : { lid: s?.phase === "loop" ? TRASH.lid : 0, bag: true, spare: false, flap: 0 };
  const k = smooth(st.k / CUT_FADE);
  const back = st.k > 0.5;
  return { lid: before.lid * (1 - k), bag: back || before.bag, spare: back || before.spare, flap: before.flap * (1 - k) };
}

const chutePlace = (): Placement => itemPlacements().find((p) => p.id === copiesOf("trash_chute")[0].id)!;

export function binBuild(place: Placement): { model: THREE.Group; extras: THREE.Group[]; owners: string[] } {
  const chute = chutePlace();
  const g = placed(chute);
  g.name = `${chute.id}.live`;
  return { model: buildModel(place), extras: [g], owners: [chute.id] };
}

function binFx(live: Live) {
  const lid = live.part("bin.lid");
  const bag = live.part("bin.bag");
  const spare = live.part("bin.spare");
  const flap = live.part("chute.flap.rubbish");
  return (st: FxState) => {
    const v = binShown(st);
    if (lid) lid.rotation.x = -v.lid;
    if (bag) bag.visible = v.bag;
    if (spare) spare.visible = v.spare;
    if (flap) flap.rotation.x = v.flap;
  };
}

function sinkFx(live: Live) {
  const home = live.part("sink.sponge");
  const dishes = Array.from({ length: SINK.rack.slots }, (_, k) => live.part(`sink.rack.dish${k}`));
  if (home) own([home]);
  return (st: FxState) => {
    const v = sinkShown(st);
    if (home) show(home, v.sponge > 0.01, v.sponge);
    dishes.forEach((d, k) => {
      if (d) d.visible = k < v.dishes;
    });
  };
}

export const KITCHEN_KITS: Kit[] = [
  {
    kind: "kitchen_sink",
    moves: [
      {
        id: "dishes",
        group: "chore",
        item: "kitchen_sink",
        held: "sponge",
        enter: DISHES_ENTER,
        loop: DISHES_LOOP,
        exit: DISHES_EXIT,
        facing: "free",
        allow: [
          { body: /^hand\.[LR]$/, part: /^(sink\.|counter\.)/ },
          { body: /^forearm\.L$/, part: /^sink\.rack\.plate$/ },
        ],
        frame: fadeHeld(dishesFrame),
      },
      {
        id: "wipe_table",
        group: "chore",
        item: "kitchen_sink",
        held: "sponge",
        enter: WIPE_ENTER,
        loop: WIPE.loop,
        exit: WIPE_EXIT,
        stops: ["kitchen_sink", "dining_table", "kitchen_sink"],
        facing: "free",
        exitBlend: 0.05,
        allow: [
          { body: /^hand\.[LR]$/, part: /^(sink\.|counter\.|table\.)/ },
        ],
        frame: fadeHeld(wipeFrame),
      },
    ],
    fx: sinkFx,
  },
  {
    kind: "trash_bin",
    moves: [
      {
        id: "trash",
        group: "chore",
        item: "trash_bin",
        held: "trash_bag_tied",
        enter: TRASH_ENTER,
        loop: TRASH.loop,
        exit: TRASH_EXIT,
        stops: ["trash_bin", "trash_chute", "trash_bin"],
        facing: "free",
        exitBlend: 0.05,
        allow: [
          { body: /^hand\.[LR]$/, part: /^(bin\.|chute\.)/ },
          { body: /^forearm\.[LR]$/, part: /^(bin\.(lid|bag)|chute\.(flap|pull))/ },
        ],
        frame: fadeHeld(trashFrame),
      },
    ],
    fx: binFx,
    build: binBuild,
  },
];
