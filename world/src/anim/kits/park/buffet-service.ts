import type { Point } from "../../../layout";
import { PARK_DIMS } from "../../../station/park/dims";
import type { Frame, Held } from "../../frame";
import { sm } from "../salon/common";
import { floorAt } from "../../spots";
import type { FxState } from "../types";
import { ROBOT_STEPS, backSeconds, stepStart, type BuffetOrder, type Times } from "./buffet-plan";
import { CLOSED, basketHeld, counterSpot, counterYaw, rackBasket, rackThermos, stockYaw, thermosHeld, type Kiosk } from "./buffet-kiosk";
import { homeFrame, idleFrame, onCounter, prepFrame, prepTotal, restTools, returnFrame, returnPlaced } from "./buffet-robot";

// The buffet robot's day as a pure function of the orders' clocks: which order it is making, carrying home or taking
// back to the rack; what stands on the counter; which stock copies are on the racks. The layer (station/park/buffet.ts)
// keeps the orders (BuffetJob) from the live states and draws what this returns. Shared with the tests.

export type BuffetJob = {
  key: string;
  item: string;
  order: BuffetOrder;
  // The move's clock origin (actor time), the rack slot its basket or thermos comes from, its times at the move's pace,
  // and the copy's own way time.
  origin: number;
  slot: number;
  T: Times;
  own: number;
  // Actor time of a cut (null if none), of the moment the engram set the order back on the counter, and of the start
  // of the robot's return job.
  cut: number | null;
  returned: number | null;
  back: number | null;
  done: boolean;
  state: FxState | null;
  seen: number;
  where: { kiosk: Point; place: Point };
  robotAt?: Point;
};

export type BuffetAt = {
  frame: Frame;
  // Everything the layer draws besides the robot, in world yaw: the order in the robot's hands or on the counter,
  // the kitchen's tools, the stock on the racks.
  props: Held[];
  counter: Held[];
  stock: { baskets: boolean[]; thermoses: boolean[] };
  source: string;
  finished: string[];
};

export const BUFFET_STEPS = { fade: 0.6 };

const K = PARK_DIMS.kiosk;

// When the robot's hands have taken the stock copy off its rack (move time).
export function takenAt(j: Pick<BuffetJob, "order" | "T">): number {
  return j.T.order + stepStart(j.order, "take") + (j.order.kind === "picnic" ? ROBOT_STEPS.take : ROBOT_STEPS.thermosTake) * 0.4;
}

// The stock copies on the racks (world yaw), each at `opacity`.
export function stockHeld(k: Kiosk, baskets: number[], thermoses: number[]): Held[] {
  const y = stockYaw(k);
  return [...baskets.flatMap((o, i) => (o > 0.001 ? basketHeld(rackBasket(k, i), y, { ...CLOSED, opacity: o }) : [])), ...thermoses.flatMap((o, i) => (o > 0.001 ? [thermosHeld(rackThermos(k, i), y, true, o)] : []))];
}

function fade(list: Held[], k: number): Held[] {
  return list.map((h) => ({ ...h, opacity: h.opacity * k })).filter((h) => h.opacity > 0.001);
}

export function buffetAt(k: Kiosk, jobs: BuffetJob[], time: number, still = false): BuffetAt {
  const sorted = [...jobs].sort((a, b) => a.origin - b.origin);
  const baskets = K.baskets.map(() => 1);
  const thermoses = K.thermoses.map(() => 1);
  const counter: Held[] = [];
  const finished: string[] = [];
  let frame: Frame | null = null;
  let item: Held[] = [];
  let tools: Held[] | null = null;
  let source = "idle";
  let busyUntil = -Infinity;
  for (const j of sorted) {
    const s = time - j.origin;
    const total = prepTotal(j.order);
    const ready = j.T.ready;
    const cutMove = j.cut !== null ? j.cut - j.origin : null;
    const aborted = cutMove !== null && cutMove < ready;
    const grabbed = cutMove === null || cutMove >= j.T.grab;
    // The stock copy: off the rack from the robot's take until the robot puts it back, or a cut brings it back.
    const out = s >= takenAt(j);
    let shown = out ? 0 : 1;
    if (out && j.cut !== null) shown = sm(time - j.cut, 0, BUFFET_STEPS.fade);
    if (out && j.back !== null && time - j.back >= returnPlaced()) shown = 1;
    const list = j.order.kind === "picnic" ? baskets : thermoses;
    if (j.slot < list.length) list[j.slot] = Math.min(list[j.slot], shown);
    // The robot: making the order, walking home, or (after a cut before it was ready) letting it go.
    const prepping = s >= j.T.order && s < ready + ROBOT_STEPS.home;
    if (!frame && prepping && !still) {
      if (aborted && j.cut !== null && time >= j.cut) {
        if (time - j.cut < BUFFET_STEPS.fade) {
          const at = prepFrame(k, j.order, j.slot, Math.max(0, cutMove! - j.T.order), j.cut);
          item = fade(at.item, 1 - sm(time - j.cut, 0, BUFFET_STEPS.fade));
          tools = [...fade(at.tools, 1 - sm(time - j.cut, 0, BUFFET_STEPS.fade)), ...fade(restTools(k), sm(time - j.cut, 0, BUFFET_STEPS.fade))];
          source = `drop:${j.key}`;
          frame = idleFrame(k, time);
          busyUntil = j.cut + BUFFET_STEPS.fade;
        }
      } else if (s - j.T.order < total) {
        const at = prepFrame(k, j.order, j.slot, s - j.T.order, time);
        frame = at.frame;
        item = at.item;
        tools = at.tools;
        source = `prep:${j.key}`;
        busyUntil = j.origin + ready + ROBOT_STEPS.home;
      } else {
        const h = homeFrame(k, s - ready, time);
        frame = h.frame;
        source = `home:${j.key}`;
        busyUntil = j.origin + ready + ROBOT_STEPS.home;
      }
    }
    // On the counter: from the moment it is set there until the engram's hand closes on it.
    if (!aborted && s >= ready && s < j.T.grab && (cutMove === null || cutMove >= s || cutMove >= j.T.grab)) counter.push(...onCounter(k, j.order));
    if (!aborted && j.cut !== null && cutMove! >= ready && cutMove! < j.T.grab && time >= j.cut) {
      // Cut while it stood on the counter: it fades there, and its stock copy fades back in on the rack.
      const q = 1 - sm(time - j.cut, 0, BUFFET_STEPS.fade);
      if (q > 0.001) counter.push(...fade(onCounter(k, j.order), q));
    }
    void grabbed;
    // Set back on the counter by the engram: it stands there until the robot takes it back to its rack.
    if (j.returned !== null && time >= j.returned) {
      if (j.back === null && (still || time >= busyUntil) && !frame) j.back = time;
      const b = j.back;
      if (b === null || still) {
        if (still && time - j.returned >= backSeconds()) {
          if (j.slot < list.length) list[j.slot] = 1;
          finished.push(j.key);
        } else counter.push(...(j.order.kind === "picnic" ? basketHeld(counterSpot(k), counterYaw(k), CLOSED) : [thermosHeld(counterSpot(k), counterYaw(k), true)]));
      } else if (time - b < backSeconds()) {
        if (!frame) {
          const at = returnFrame(k, j.order.kind, j.slot, counterYaw(k), time - b, time);
          frame = at.frame;
          item = at.item;
          source = `back:${j.key}`;
        }
      } else finished.push(j.key);
    }
    if (j.cut !== null && time - j.cut > BUFFET_STEPS.fade && (aborted || j.returned === null) && !(prepping && !aborted)) finished.push(j.key);
  }
  // The robot stands on the kiosk's raised floor (the buffet forecourt's).
  const shown = frame ?? idleFrame(k, time);
  shown.rootY = (shown.rootY ?? 0) + floorAt(shown.x, shown.y);
  return {
    frame: shown,
    props: [...item, ...(tools ?? restTools(k)), ...counter, ...stockHeld(k, baskets, thermoses)],
    counter,
    stock: { baskets: baskets.map((o) => o > 0.5), thermoses: thermoses.map((o) => o > 0.5) },
    source,
    finished,
  };
}
