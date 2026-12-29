import { describe, expect, it } from "vitest";
import { restoranMealMove } from "../../src/anim/kits/kafe/guest";
import { RESTORAN_SERVED, SERVE, TABLE_CLOCK, TABLE_STATES } from "../../src/anim/kits/kafe/plan";
import { timesOfMove } from "../../src/anim/kits/kafe/times";
import { BAR_MOVE } from "../../src/anim/kits/bar/common";
import { BAR_SEAT_EXIT } from "../../src/anim/kits/barsokak/guest";
import { STREET_BAR } from "../../src/anim/kits/barsokak/plan";
import { barTimesOfMove } from "../../src/anim/kits/barsokak/times";
import type { FxState } from "../../src/anim/kits/types";
import { stationPlacements } from "../../src/station/registry";
import { buildBarService, type BarEntry, type BarService } from "../../src/station/barsokak/service";
import { buildService, type Service, type ServiceEntry } from "../../src/station/kafe/service";
import { RESTORAN_KITCHEN_LIVERY, RESTORAN_LIVERY } from "../../src/station/restoran/scene";
import { installKafeSokak, isPart } from "../restoran/fixture";
import { MEALS } from "../restoran/orders";

// Whole visits at the restaurant and the bar driven through the seats' live state, the way the screen drives them:
// the order is made, brought, left when the guest goes, and cleared; no robot ever jumps.
const recipe = installKafeSokak();
const RATE = 30;
const STEP = 2.4 / RATE;

// `from`: a move handed over seated is published from the moment the last one ended (its clock runs from `start`).
type Visit = { seat: string; move: string; start: number; cut: number | null; leave: number; enter: number; loop: number; exit: number; from?: number };

function state(v: Visit, time: number): FxState | null {
  if (time < (v.from ?? v.start)) return null;
  const base = { move: v.move, cycle: 0, k: 0, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time, robot: false, started: v.from ?? v.start, origin: v.start, stopped: null, cut: false } as FxState;
  const stop = v.cut ?? v.leave;
  const exit = v.cut !== null ? 1 : v.exit;
  if (time < stop) {
    const t = time - v.start;
    if (t < v.enter) return { ...base, phase: "enter", t };
    return { ...base, phase: "loop", t: (t - v.enter) % v.loop, cycle: Math.floor((t - v.enter) / v.loop) };
  }
  const since = stop - v.start;
  const stopped = since < v.enter ? { phase: "enter" as const, t: since } : { phase: "loop" as const, t: 0 };
  if (time < stop + exit) return { ...base, phase: "exit", t: ((time - stop) / exit) * v.exit, cut: v.cut !== null, stopped, cycle: Math.floor((stop - v.start - v.enter) / v.loop) };
  return { ...base, phase: "idle", move: null, t: 0 };
}

function guest(visits: Visit[], time: number, outside: { x: number; y: number }): { x: number; y: number } {
  const v = visits.find((x) => time >= x.start - 4 && time < (x.cut ?? x.leave) + x.exit + 3);
  if (!v) return outside;
  const t = recipe.items.find((i) => i.id === v.seat)!;
  return { x: t.stand[0], y: t.stand[1] };
}

type Step = { time: number; at: { id: string; x: number; y: number; job: string | null }[]; tender: ReturnType<BarService["tender"]> | null };

function drive(update: (time: number, actors: { x: number; y: number }[]) => Omit<Step, "time">, visits: Visit[], until: number, outside: { x: number; y: number }): Step[] {
  const log: Step[] = [];
  for (let k = 0; k <= until * RATE; k++) {
    const time = k / RATE;
    for (const v of visits) {
      const st = state(v, time);
      if (!st) continue;
      TABLE_STATES.set(v.seat, st);
      TABLE_CLOCK.time = time;
      TABLE_CLOCK.frame = TABLE_CLOCK.now;
    }
    log.push({ time, ...update(time, [guest(visits, time, outside)]) });
  }
  return log;
}

function jumps(log: Step[]): string[] {
  const out: string[] = [];
  for (let i = 1; i < log.length; i++)
    log[i].at.forEach((r, k) => {
      const p = log[i - 1].at[k];
      const d = Math.hypot(r.x - p.x, r.y - p.y);
      if (d > STEP) out.push(`${r.id} moved ${d.toFixed(3)} m at ${log[i].time.toFixed(2)}`);
    });
  return out.slice(0, 6);
}

describe("restaurant service: a whole visit through the table state", () => {
  const zone = recipe.sections.find((x) => x.id === "restoran")!.box;
  const outside = { x: zone[2] + 6, y: zone[3] + 6 };
  it("is cooked in the open kitchen, served, left when the guest goes and cleared", () => {
    TABLE_STATES.clear();
    const service: Service = buildService(recipe.service.filter(isPart("restoran_")) as ServiceEntry[], { zone, name: "restoran", reach: RESTORAN_SERVED.reach, livery: RESTORAN_LIVERY, kitchenLivery: RESTORAN_KITCHEN_LIVERY });
    const move = restoranMealMove(MEALS[0]);
    const T = timesOfMove(move);
    const seat = "restoran_table_19";
    const v: Visit = { seat, move, start: 2, cut: null, leave: 2 + T.enter + SERVE.loop.eat * 3, enter: T.enter, loop: SERVE.loop.eat, exit: SERVE.exit };
    const log = drive(
      (time, actors) => {
        service.update(time, actors);
        return { at: [...service.probe(), ...service.kitchen().map((c) => ({ id: c.id, x: c.frame?.x ?? 0, y: c.frame?.y ?? 0, job: c.job }))], tender: null };
      },
      [v],
      v.leave + 60,
      outside,
    );
    const owner = recipe.service.filter(isPart("restoran_robot")).find((r) => "seats" in r && r.seats.some((s) => s.item === seat))!.id;
    const at = (t: number) => log[Math.round(t * RATE)].at.find((r) => r.id === owner)!;
    expect(at(v.start + T.handed - 0.2).job).toBe("serve");
    expect(log[Math.round((v.start + SERVE.sit + 2) * RATE)].at.find((r) => r.id === "restoran_chef")!.job, "the cook is making it").toBe("prep");
    expect(log.some((l) => l.time > v.leave && l.at.find((r) => r.id === owner)!.job === "clear"), "the table is cleared").toBe(true);
    expect(log[log.length - 1].at.find((r) => r.id === owner)!.job).toBeNull();
    expect(jumps(log)).toEqual([]);
  });
});

describe("bar service: whole visits through the seat state", () => {
  const zone = recipe.sections.find((x) => x.id === "bar")!.box;
  const outside = { x: zone[2] + 6, y: zone[3] + 6 };
  const shelf = stationPlacements().find((p) => p.kind === "barsokak arka rafi") ?? null;
  const build = () => {
    TABLE_STATES.clear();
    return buildBarService(recipe.service.filter((e) => e.id.startsWith("bar_")) as BarEntry[], { zone, shelf });
  };
  const visit = (seat: string, move: string, start: number, cut: number | null = null, cycles = 2): Visit => {
    const T = barTimesOfMove(move);
    const loop = BAR_MOVE.loopMarks[BAR_MOVE.loopMarks.length - 1];
    return { seat, move, start, cut, leave: start + T.enter + loop * cycles, enter: T.enter, loop, exit: BAR_SEAT_EXIT };
  };
  const step = (service: BarService) => (time: number, actors: { x: number; y: number }[]) => {
    service.update(time, actors);
    const t = service.tender();
    return { at: [{ id: "bar_tender", x: t.frame?.x ?? 0, y: t.frame?.y ?? 0, job: t.job }, ...service.waiter.probe()], tender: t };
  };

  it("makes a stool's drink, serves it across the counter, leaves the glass when the guest goes and clears it", () => {
    const service = build();
    const v = visit("bar_stool_6", `${STREET_BAR.counter}negroni`, 1);
    const T = barTimesOfMove(v.move);
    const log = drive(step(service), [v], v.leave + 40, outside);
    const tender = (t: number) => log[Math.round(t * RATE)].tender!;
    expect(tender(v.start + T.prep + 1).job, "the bartender is making it").toBe("stool");
    expect(tender(v.start + T.prep + 3).held.length, "with the glass in hand").toBeGreaterThan(0);
    expect(log.some((l) => l.time > v.leave && l.tender!.job === "clear"), "the glass is cleared").toBe(true);
    expect(log[log.length - 1].tender!.job).toBeNull();
    expect(jumps(log)).toEqual([]);
  });

  it("puts a high table's drink on the pass, where the waiter takes it to the table, then clears it", () => {
    const service = build();
    const v = visit("bar_table_4", `${STREET_BAR.high}beer`, 1);
    const T = barTimesOfMove(v.move);
    const log = drive(step(service), [v], v.leave + 50, outside);
    const waiter = (t: number) => log[Math.round(t * RATE)].at.find((r) => r.id === "bar_robot")!;
    expect(log[Math.round((v.start + T.prep + 1) * RATE)].tender!.job).toBe("pass");
    expect(waiter(v.start + T.handed - 0.2).job).toBe("serve");
    expect(log.some((l) => l.time > v.leave && l.at.find((r) => r.id === "bar_robot")!.job === "clear"), "the waiter clears it").toBe(true);
    expect(jumps(log)).toEqual([]);
  });

  it("drops the drink when the guest leaves before it is set down, and leaves nothing to clear", () => {
    const service = build();
    const move = `${STREET_BAR.counter}mojito`;
    const v = visit("bar_stool_2", move, 1, 1 + barTimesOfMove(move).set - 2);
    const log = drive(step(service), [v], v.cut! + 20, outside);
    expect(log.some((l) => l.time > v.cut! + 1 && l.tender!.job === "clear")).toBe(false);
    expect(log[log.length - 1].tender!.job).toBeNull();
    expect(jumps(log)).toEqual([]);
  });

  it("hands a second drink over seated at the same stool: the first glass stays until the new one is set down", () => {
    const service = build();
    const first = visit("bar_stool_4", `${STREET_BAR.counter}beer`, 1, null, 1);
    const T2 = barTimesOfMove(`${STREET_BAR.counter}whisky`);
    const origin = first.leave - T2.prep;
    const second: Visit = { ...visit("bar_stool_4", `${STREET_BAR.counter}whisky`, origin), from: first.leave };
    const log = drive(step(service), [{ ...first, exit: 0 }, second], second.leave + 30, outside);
    // The first glass stands on the counter, drawn by the bar, from the hand-over until the second is set down.
    const lefts = (t: number) => log[Math.round(t * RATE)].tender!;
    expect(lefts(first.leave + 0.5).job).toBe("stool");
    expect(jumps(log)).toEqual([]);
    expect(log[Math.round((origin + T2.prep + 1) * RATE)].tender!.job).toBe("stool");
  });
});
