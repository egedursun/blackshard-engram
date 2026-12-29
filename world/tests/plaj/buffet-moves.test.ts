import { describe, expect, it } from "vitest";
import type { Held } from "../../src/anim/frame";
import { move } from "../../src/anim/kits";
import { LOUNGER_ORDERS } from "../../src/anim/kits/plaj/buffet";
import { geoOf, ownSeconds } from "../../src/anim/kits/plaj/buffet-guest";
import { BEACH_ORDERS, GUEST, WAY, buffetLegs, plajMove, timesOf, type PlajOrder } from "../../src/anim/kits/plaj/buffet-plan";
import { clearFrame, counterSpot, orderHeld, robotFrame, returnSpot, type Kiosk } from "../../src/anim/kits/plaj/buffet-robot";
import { copiesOf, spot } from "../../src/anim/spots";
import { PACED_SPEEDS } from "../../src/anim/paced";
import type { Ctx, Spot } from "../../src/anim/kits/types";
import { route } from "../../src/nav";
import { station, venueAt } from "../../src/station/layout";
import { runFor, sweep } from "../anim/harness";
import { useStation } from "../station-setup";

// The engram's side of the beach buffet: every lounger within the walk's budget and inside the beach, one clock with
// the robot (the order taken where the robot set it, at the moment it is there; the empties set down where the robot
// takes them from), the server's paced timing, and every way of stopping it carrying what it holds back to the
// counter, continuously and clear of everything.

useStation();

const k = (station as unknown as { service: { id: string; kiosk?: Kiosk }[] }).service.find((s) => s.id === "plaj_robot")!.kiosk!;
const LOUNGERS: Spot[] = copiesOf("plaj_lounger");
const COUNTER: Spot = copiesOf("plaj_buffet")[0];

function ctxFor(o: PlajOrder, lounger: Spot): Ctx {
  return { move: plajMove(o), copy: 0, spot: lounger, stops: [COUNTER, lounger, COUNTER], origin: { x: COUNTER.stand.x, y: COUNTER.stand.y, heading: COUNTER.look }, robot: false } as Ctx;
}

const gap = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// One order of every kind and every vessel, pack or way of eating.
const SAMPLE: PlajOrder[] = [
  ...new Map(BEACH_ORDERS.map((o) => [o.kind === "drink" ? `d:${o.drink.vessel}` : o.kind === "snack" ? `s:${o.snack.pack}:${o.snack.eat}` : `${o.kind}:${o.meal.family}:${o.meal.utensil}`, o] as const)).values(),
];

describe("beach buffet: the way between the counter and every lounger", () => {
  it("has twelve loungers and the counter in the beach", () => {
    expect(LOUNGERS.length).toBe(12);
    expect(venueAt(COUNTER.stand.x, COUNTER.stand.y)?.id).toBe("plaj");
  });

  it("walks to every lounger inside the beach, on free floor, within the walk's budget", () => {
    const problems: string[] = [];
    for (const l of LOUNGERS) {
      const g = geoOf(ctxFor(BEACH_ORDERS[0], l));
      let len = 0;
      for (let i = 1; i < g.route.length; i++) len += Math.hypot(g.route[i].x - g.route[i - 1].x, g.route[i].y - g.route[i - 1].y);
      if (len > WAY) problems.push(`${l.id}: ${len.toFixed(2)} m is over the ${WAY} m budget`);
      if (!route([COUNTER.stand.x, COUNTER.stand.y], [l.stand.x, l.stand.y])) problems.push(`${l.id}: no free route`);
      for (const p of g.route) if (venueAt(p.x, p.y)?.id !== "plaj") problems.push(`${l.id}: the way leaves the beach at ${p.x.toFixed(2)},${p.y.toFixed(2)}`);
      for (const v of PACED_SPEEDS) if (ownSeconds(g, v) > timesOf(BEACH_ORDERS[0], v).walk + 1e-9) problems.push(`${l.id}: the stroll at ${v} is longer than its budget`);
    }
    expect(problems).toEqual([]);
  });
});

describe("beach buffet: one clock with the robot and the server", () => {
  it("lists every order once, at the lounger, with the counter, lounger, counter stops", () => {
    expect(LOUNGER_ORDERS.length).toBe(BEACH_ORDERS.length);
    for (const m of LOUNGER_ORDERS) {
      expect(m.item).toBe("plaj_lounger");
      expect(m.stops).toEqual(["plaj_buffet", "plaj_lounger", "plaj_buffet"]);
      expect(m.walkOut).toBe(true);
      expect(move(m.id)).toBeTruthy();
    }
  });

  it("adds its paced legs up to its enter and exit at the slowest, the default and the fastest speeds", () => {
    for (const o of BEACH_ORDERS) {
      const m = move(plajMove(o))!;
      for (const v of PACED_SPEEDS) {
        const p = m.paced!(v);
        const T = timesOf(o, v);
        const legs = buffetLegs(o, v);
        const sum = (phase: "enter" | "exit") => legs.filter((l) => l.phase === phase).reduce((a, l) => a + l.dur, 0);
        expect(p.enter).toBeCloseTo(T.enter, 9);
        expect(p.exit).toBeCloseTo(T.exit, 9);
        expect(sum("enter")).toBeCloseTo(T.enter, 6);
        expect(sum("exit")).toBeCloseTo(T.exit, 6);
      }
    }
  });

  it("takes the order exactly where and when the robot has set it on the counter", () => {
    const problems: string[] = [];
    for (const o of BEACH_ORDERS) {
      const T = timesOf(o);
      const m = move(plajMove(o))!;
      const ctx = ctxFor(o, LOUNGERS[0]);
      const robot = robotFrame(k, o, T.ready - T.start + 1e-6, 0);
      if (!robot.done) problems.push(`${plajMove(o)}: not on the counter at ready`);
      const before = m.frame(ctx, "enter", T.grab - 1e-3, { cycle: 0, cut: false, from: null, stopped: null });
      if (before.held.length) problems.push(`${plajMove(o)}: the engram draws it before its hand closes`);
      const at = m.frame(ctx, "enter", T.grab + 1e-4, { cycle: 0, cut: false, from: null, stopped: null });
      const lead = at.held[0];
      const want = robot.onCounter[0];
      if (!lead || !want) problems.push(`${plajMove(o)}: nothing to hand over`);
      else if (gap(lead.at!, want.at!) > 2e-3) problems.push(`${plajMove(o)}: taken ${gap(lead.at!, want.at!).toFixed(4)} m from where it stands`);
      if (gap(counterSpot(k), orderHeld(o, counterSpot(k), Math.PI, 0)[0].at!) > 0.3) problems.push(`${plajMove(o)}: odd base`);
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it("sets the empties down where the robot takes them from, and still draws them there until its move ends", () => {
    const problems: string[] = [];
    for (const o of SAMPLE) {
      const T = timesOf(o);
      const m = move(plajMove(o))!;
      const ctx = ctxFor(o, LOUNGERS[0]);
      const end = m.frame(ctx, "exit", T.exit - 1e-3, { cycle: 0, cut: false, from: null, stopped: null });
      const theirs = clearFrame(k, o, o.kind === "drink" ? end.held.length ? 1 : 1 : 1, "back", 0, 0).onCounter;
      const lead: Held | undefined = end.held[0];
      if (!lead) {
        problems.push(`${plajMove(o)}: leaves nothing on the counter`);
        continue;
      }
      if (gap(lead.at!, theirs[0].at!) > 2e-3) problems.push(`${plajMove(o)}: set down ${gap(lead.at!, theirs[0].at!).toFixed(4)} m from where the robot takes it`);
      if (gap(returnSpot(k), [lead.at![0], returnSpot(k)[1], lead.at![2]]) > 0.25) problems.push(`${plajMove(o)}: not on the counter's west end`);
      const stand = m.frame(ctx, "exit", T.exit, { cycle: 0, cut: false, from: null, stopped: null });
      if (Math.hypot(stand.x - COUNTER.stand.x, stand.y - COUNTER.stand.y) > 1e-3) problems.push(`${plajMove(o)}: ends ${Math.hypot(stand.x - COUNTER.stand.x, stand.y - COUNTER.stand.y).toFixed(3)} m from the counter's stand`);
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });
});

// The beats a stop can fall on: at the counter waiting, reaching, carrying away; on the way; sitting down; seated with
// the order on the lap; in the loop.
function stopsOf(o: PlajOrder): number[] {
  const T = timesOf(o);
  return [GUEST.in + 0.5, T.grab - 0.2, T.grab + 0.4, T.leave + 3, T.leave + T.walk - 1, T.enter - 0.6, T.enter + 2];
}

const ONE: PlajOrder[] = [BEACH_ORDERS.find((o) => o.kind === "meal" && o.meal.utensil === "knife_fork")!, BEACH_ORDERS.find((o) => o.kind === "meal" && o.meal.utensil === "hands")!, BEACH_ORDERS.find((o) => o.kind === "drink")!, BEACH_ORDERS.find((o) => o.kind === "snack" && o.snack.eat === "pick")!, BEACH_ORDERS.find((o) => o.kind === "ice")!];

describe("beach buffet: stopped anywhere, it carries what it holds back to the counter", () => {
  for (const o of ONE)
    for (const cut of [false, true])
      it(`${plajMove(o)}${cut ? " cut" : " stopped"}`, () => {
        const m = move(plajMove(o))!;
        const problems: string[] = [];
        for (const at of stopsOf(o)) {
          const r = sweep(m, runFor(m, LOUNGERS[0].id, { stop: at, cut }));
          for (const h of r.hits.slice(0, 2)) problems.push(`stop ${at.toFixed(1)}: hit ${h.body}/${h.part} at ${h.t.toFixed(2)}`);
          for (const j of r.jumps.slice(0, 2)) problems.push(`stop ${at.toFixed(1)}: jump ${j.joint} ${j.d.toFixed(3)} at ${j.t.toFixed(2)}`);
          for (const x of r.reach.slice(0, 2)) problems.push(`stop ${at.toFixed(1)}: reach ${x.side} ${x.e.toFixed(3)} at ${x.t.toFixed(2)}`);
          const last = r.frames[r.frames.length - 1];
          if (Math.hypot(last.x - COUNTER.stand.x, last.y - COUNTER.stand.y) > 0.02) problems.push(`stop ${at.toFixed(1)}: ends ${Math.hypot(last.x - COUNTER.stand.x, last.y - COUNTER.stand.y).toFixed(2)} m from the counter's stand`);
          // What it held is never left anywhere but on the counter: the order's props, in the last frame of the exit,
          // stand on the counter or nowhere.
          const kinds = new Set(orderHeld(o, [0, 0, 0], 0, 0).map((h) => h.kind.replace(/\.f\d+$/, "")));
          const held = last.held.filter((h) => kinds.has(h.kind.replace(/\.f\d+$/, "")));
          for (const h of held) if (h.at && (h.at[1] < counterSpot(k)[1] - 0.01 || h.at[1] > counterSpot(k)[1] + 0.2 || venueAt(h.at[0], h.at[2])?.id !== "plaj")) problems.push(`stop ${at.toFixed(1)}: ${h.kind} left at ${h.at.map((v) => v.toFixed(2)).join(",")}`);
        }
        expect(problems.slice(0, 10)).toEqual([]);
      });
});

describe("beach buffet: every order at one lounger, and one of each kind at every lounger", () => {
  for (const o of SAMPLE)
    it(plajMove(o), () => {
      const m = move(plajMove(o))!;
      const problems: string[] = [];
      const items = o === SAMPLE[0] ? LOUNGERS.map((l) => l.id) : [LOUNGERS[0].id, LOUNGERS[LOUNGERS.length - 1].id];
      for (const item of items) {
        const r = sweep(m, runFor(m, item));
        for (const h of r.hits.slice(0, 2)) problems.push(`${item}: hit ${h.body}/${h.part} at ${h.t.toFixed(2)}`);
        for (const j of r.jumps.slice(0, 2)) problems.push(`${item}: jump ${j.joint} ${j.d.toFixed(3)} at ${j.t.toFixed(2)}`);
        for (const x of r.reach.slice(0, 2)) problems.push(`${item}: reach ${x.side} ${x.e.toFixed(3)} at ${x.t.toFixed(2)}`);
        for (const x of r.limits.slice(0, 2)) problems.push(`${item}: limit ${x.what} at ${x.t.toFixed(2)}`);
      }
      expect(problems.slice(0, 10)).toEqual([]);
    });
  void spot;
});
