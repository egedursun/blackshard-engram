import { describe, expect, it } from "vitest";
import { BAR_MOVE } from "../../src/anim/kits/bar/common";
import { BAR_SEAT_EXIT } from "../../src/anim/kits/barsokak/guest";
import { STREET_BAR } from "../../src/anim/kits/barsokak/plan";
import { barTimesOfMove } from "../../src/anim/kits/barsokak/times";
import { restoranMealMove } from "../../src/anim/kits/kafe/guest";
import { KAFE_ORDERS, SERVE, TABLE_CLOCK, TABLE_STATES } from "../../src/anim/kits/kafe/plan";
import { kafeMealMove, timesOfMove } from "../../src/anim/kits/kafe/times";
import { spot } from "../../src/anim/spots";
import { SERVED } from "../../src/items/meals";
import type { FxState } from "../../src/anim/kits/types";
import { kafeScene } from "../../src/station/kafe";
import { station } from "../../src/station/layout";
import { installKafeSokak } from "./fixture";

// The venue robots run on the guests' own clock. On screen the guests' moves run on the live clock while the frame
// clock the venue layer is updated with is a different one (it started with the page); the café, the restaurant
// and the bar read the seats' clock once per frame together (readTableClock), and when no seat publishes on a
// frame they carry on from the last offset. So: (1) every robot stands exactly where it would if both clocks were
// the same, whatever the offset; (2) no robot jumps when the seats publish only on some frames.
installKafeSokak();
const RATE = 60;
const STEP = 2.4 / RATE;
const OFFSET = 7.25;
const base = { cycle: 0, k: 0, after: 0, lit: 0, flash: 0, lock: 0, actor: null, robot: false, stopped: null, cut: false };

type Visit = { seat: string; move: string; start: number; leave: number; enter: number; loop: number; exit: number };

function state(v: Visit, t: number): FxState | null {
  if (t < v.start) return null;
  if (t < v.leave) {
    const s = t - v.start;
    return { ...base, move: v.move, phase: s < v.enter ? "enter" : "loop", t: s < v.enter ? s : (s - v.enter) % v.loop, cycle: s < v.enter ? 0 : Math.floor((s - v.enter) / v.loop), started: v.start, origin: v.start, time: t } as FxState;
  }
  if (t < v.leave + v.exit) return { ...base, move: v.move, phase: "exit", t: t - v.leave, started: v.start, origin: v.start, stopped: { phase: "loop", t: 0 }, time: t } as FxState;
  return { ...base, move: null, phase: "idle", t: 0, time: t } as FxState;
}

// Runs the whole Kafe sokak layer through a visit: `t` is the guests' clock, `t - offset` the frame clock; the seat
// publishes on the frames `publish` allows. Returns every robot's root, frame by frame.
function run(v: Visit, offset: number, publish: (k: number) => boolean): Map<string, { x: number; y: number }>[] {
  TABLE_STATES.clear();
  KAFE_ORDERS.clear();
  const layer = kafeScene(station.venues.find((x) => x.id === "kafe")!);
  const out: Map<string, { x: number; y: number }>[] = [];
  const until = v.leave + v.exit + 40;
  for (let k = 0; k <= until * RATE; k++) {
    const t = k / RATE;
    const st = state(v, t);
    if (st && publish(k)) {
      TABLE_STATES.set(v.seat, st);
      TABLE_CLOCK.time = t;
      TABLE_CLOCK.frame = TABLE_CLOCK.now;
    }
    const guest = t < v.leave + v.exit ? spot(v.seat).stand : { x: 40, y: -10 };
    layer.update?.(t - offset, 1 / RATE, [guest]);
    out.push(new Map((layer.roots?.() ?? []).map((r) => [r.id, { x: r.x, y: r.y }])));
  }
  return out;
}

function apart(a: Map<string, { x: number; y: number }>[], b: Map<string, { x: number; y: number }>[]): string[] {
  const found: string[] = [];
  a.forEach((m, k) => {
    for (const [id, p] of m) {
      const q = b[k].get(id);
      if (!q || Math.hypot(p.x - q.x, p.y - q.y) > 1e-6) found.push(`${id} at ${(k / RATE).toFixed(2)} s`);
    }
  });
  return found.slice(0, 5);
}

function jumps(log: Map<string, { x: number; y: number }>[]): string[] {
  const found: string[] = [];
  for (let k = 1; k < log.length; k++)
    for (const [id, p] of log[k]) {
      const q = log[k - 1].get(id);
      const d = q ? Math.hypot(p.x - q.x, p.y - q.y) : 0;
      if (d > STEP) found.push(`${id} moved ${d.toFixed(3)} m at ${(k / RATE).toFixed(2)} s`);
    }
  return found.slice(0, 5);
}

function moved(log: Map<string, { x: number; y: number }>[], prefix: string): number {
  let far = 0;
  for (let k = 1; k < log.length; k++)
    for (const [id, p] of log[k]) {
      const q = log[k - 1].get(id);
      if (id.startsWith(prefix) && q) far += Math.hypot(p.x - q.x, p.y - q.y);
    }
  return far;
}

const meal = SERVED.find((m) => m.id === "grilled_salmon")!;
const visits: [string, string, Visit][] = [
  ["café", "kafe_", (() => { const move = kafeMealMove(meal); const T = timesOfMove(move); return { seat: "kafe_table_6", move, start: 2, leave: 2 + T.enter + SERVE.loop.eat * 2, enter: T.enter, loop: SERVE.loop.eat, exit: SERVE.exit }; })()],
  ["restaurant", "restoran_", (() => { const move = restoranMealMove(meal); const T = timesOfMove(move); return { seat: "restoran_table_9", move, start: 2, leave: 2 + T.enter + SERVE.loop.eat * 2, enter: T.enter, loop: SERVE.loop.eat, exit: SERVE.exit }; })()],
  ["bar (high table)", "bar_", (() => { const move = `${STREET_BAR.high}negroni`; const T = barTimesOfMove(move); const loop = BAR_MOVE.loopMarks[BAR_MOVE.loopMarks.length - 1]; return { seat: "bar_table_2", move, start: 2, leave: 2 + T.enter + loop * 2, enter: T.enter, loop, exit: BAR_SEAT_EXIT }; })()],
  ["bar (stool)", "bar_", (() => { const move = `${STREET_BAR.counter}negroni`; const T = barTimesOfMove(move); const loop = BAR_MOVE.loopMarks[BAR_MOVE.loopMarks.length - 1]; return { seat: "bar_stool_4", move, start: 2, leave: 2 + T.enter + loop * 2, enter: T.enter, loop, exit: BAR_SEAT_EXIT }; })()],
];

describe("Kafe sokak's robots run on the guests' clock", () => {
  for (const [name, prefix, v] of visits) {
    it(`${name}: every robot stands where it would with one clock, at any offset, and never jumps when seats publish on some frames only`, () => {
      const same = run(v, 0, () => true);
      expect(moved(same, prefix), "the visit moves the section's robots").toBeGreaterThan(5);
      const offset = run(v, OFFSET, () => true);
      expect(apart(offset, same)).toEqual([]);
      const gaps = run(v, OFFSET, (k) => k % 7 < 4);
      expect(apart(gaps, same)).toEqual([]);
      expect(jumps(gaps)).toEqual([]);
    });
  }
});
