import { describe, expect, it } from "vitest";
import { kafeDrinkMove, kafeMealMove } from "../../src/anim/kits/kafe/guest";
import { SERVE, TABLE_CLOCK, TABLE_STATES } from "../../src/anim/kits/kafe/plan";
import { timesOfMove } from "../../src/anim/kits/kafe/times";
import { isKitchen, type ServiceRobot } from "../../src/station/kafe/service";
import type { FxState } from "../../src/anim/kits/types";
import { buildService, type Service } from "../../src/station/kafe/service";
import { installKafe } from "./fixture";
import { DRINKS, MEALS } from "./orders";

const recipe = installKafe();
const RATE = 30;
const STEP = 2.4 / RATE;

type Visit = { table: string; move: string; start: number; cut: number | null; leave: number };

function state(v: Visit, time: number): FxState | null {
  if (time < v.start) return null;
  const base = { move: v.move, cycle: 0, k: 0, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time, robot: false, started: v.start, stopped: null, cut: false } as FxState;
  const stop = v.cut ?? v.leave;
  const exit = v.cut !== null ? 1 : SERVE.exit;
  const KAFE_ENTER = timesOfMove(v.move).enter;
  if (time < stop) {
    const t = time - v.start;
    if (t < KAFE_ENTER) return { ...base, phase: "enter", t };
    const loop = (t - KAFE_ENTER) % SERVE.loop.eat;
    return { ...base, phase: "loop", t: loop, cycle: Math.floor((t - KAFE_ENTER) / SERVE.loop.eat) };
  }
  const since = stop - v.start;
  const stopped = since < KAFE_ENTER ? { phase: "enter" as const, t: since } : { phase: "loop" as const, t: 0 };
  if (time < stop + exit) return { ...base, phase: "exit", t: ((time - stop) / exit) * SERVE.exit, cut: v.cut !== null, stopped };
  return { ...base, phase: "idle", move: null, t: 0 };
}

const zone = recipe.sections.find((x) => x.id === "kafe")!.box;
const outside = { x: zone[2] + 6, y: zone[3] + 6 };

// Where the guest is: at the table during a visit, walking inside the café between visits that follow each other,
// and out on the station otherwise.
function guest(visits: Visit[], time: number): { x: number; y: number } {
  const v = visits.find((x) => time >= x.start - 4 && time < (x.cut ?? x.leave) + SERVE.exit + 3);
  if (!v) return outside;
  const t = recipe.items.find((i) => i.id === v.table)!;
  return { x: t.stand[0], y: t.stand[1] };
}

function run(service: Service, visits: Visit[], until: number) {
  const log: { time: number; robots: ReturnType<Service["probe"]>; kitchen: ReturnType<Service["kitchen"]> }[] = [];
  for (let k = 0; k <= until * RATE; k++) {
    const time = k / RATE;
    for (const v of visits) {
      const st = state(v, time);
      if (!st) continue;
      TABLE_STATES.set(v.table, st);
      TABLE_CLOCK.time = time;
      TABLE_CLOCK.frame = TABLE_CLOCK.now;
    }
    service.update(time, [guest(visits, time)]);
    log.push({
      time,
      robots: [...service.probe(), ...service.kitchen().map((c) => ({ id: c.id, job: c.job, table: c.table, x: c.frame?.x ?? 0, y: c.frame?.y ?? 0, heading: c.frame?.heading ?? 0, carrying: false, left: 0 }))],
      kitchen: service.kitchen(),
    });
  }
  return log;
}

function jumps(log: ReturnType<typeof run>): string[] {
  const out: string[] = [];
  for (let i = 1; i < log.length; i++)
    log[i].robots.forEach((r, k) => {
      const p = log[i - 1].robots[k];
      const d = Math.hypot(r.x - p.x, r.y - p.y);
      if (d > STEP) out.push(`${r.id} moved ${d.toFixed(3)} m at ${log[i].time.toFixed(2)}`);
    });
  return out.slice(0, 6);
}

const fresh = () => {
  TABLE_STATES.clear();
  return buildService(recipe.service, { zone });
};

const ROBOTS = recipe.service.filter((r): r is ServiceRobot => !isKitchen(r));
const ownerOf = (table: string) => ROBOTS.find((r) => r.seats.some((s) => s.item === table))!.id;

describe("café service: whole visits through the table state", () => {
  it("serves, leaves the plate when the guest goes, clears it and returns to the post", () => {
    const meal = MEALS[0];
    const table = "kafe_table_6";
    const owner = ownerOf(table);
    const service = fresh();
    const T = timesOfMove(kafeMealMove(meal));
    const v: Visit = { table, move: kafeMealMove(meal), start: 2, cut: null, leave: 2 + T.enter + SERVE.loop.eat * 3 };
    const log = run(service, [v], v.leave + 45);
    const at = (t: number) => log[Math.round(t * RATE)].robots.find((r) => r.id === owner)!;
    expect(at(v.start + T.handed - 0.2)).toMatchObject({ job: "serve", carrying: true });
    expect(at(v.start + T.enter + 1).carrying).toBe(false);
    const cook = (t: number) => log[Math.round(t * RATE)].kitchen.find((c) => c.who === "chef")!;
    expect(cook(v.start + SERVE.sit + 2).job, "the cook is making the order").toBe("prep");
    expect(cook(v.start + T.ready + 0.1).pass.length, "the dish waits on the pass").toBeGreaterThan(0);
    const cleared = log.find((l) => l.time > v.leave && l.robots.find((r) => r.id === owner)!.job === "clear");
    expect(cleared, "the robot comes back to clear the table").toBeTruthy();
    expect(log[log.length - 1].robots.find((r) => r.id === owner)!.job).toBeNull();
    expect(jumps(log)).toEqual([]);
  });

  it("takes the order back to the pass when the guest leaves before it is on the table", () => {
    const service = fresh();
    const table = "kafe_table_14";
    const move = kafeDrinkMove(DRINKS[0]);
    const v: Visit = { table, move, start: 1, cut: 1 + timesOfMove(move).set - 3, leave: 0 };
    const log = run(service, [v], v.cut! + 40);
    const owner = ownerOf(table);
    expect(log.some((l) => l.robots.find((r) => r.id === owner)!.job === "abort")).toBe(true);
    expect(log.some((l) => l.robots.find((r) => r.id === owner)!.job === "clear"), "nothing was left to clear").toBe(false);
    expect(jumps(log)).toEqual([]);
  });

  it("drops the order in the kitchen when the guest leaves while it is being made: the service robot never moves", () => {
    const service = fresh();
    const table = "kafe_table_3";
    const move = kafeMealMove(MEALS[2]);
    const v: Visit = { table, move, start: 1, cut: 1 + SERVE.sit + 6, leave: 0 };
    const log = run(service, [v], v.cut! + 30);
    const owner = ownerOf(table);
    const post = log[0].robots.find((r) => r.id === owner)!;
    expect(
      log.every((l) => {
        const r = l.robots.find((x) => x.id === owner)!;
        return !r.carrying && Math.hypot(r.x - post.x, r.y - post.y) < 1e-6;
      }),
    ).toBe(true);
    expect(
      log.some((l) => l.kitchen.find((c) => c.who === "chef")!.job === "prep"),
      "the cook had started",
    ).toBe(true);
    expect(log[log.length - 1].kitchen.every((c) => c.job === null && c.pass.length === 0)).toBe(true);
    expect(jumps(log)).toEqual([]);
  });

  it("serves a new guest at another table of the same robot while it was about to clear, without a jump", () => {
    const service = fresh();
    const A = timesOfMove(kafeMealMove(MEALS[1]));
    const B = timesOfMove(kafeDrinkMove(DRINKS[2]));
    const a: Visit = { table: "kafe_table_1", move: kafeMealMove(MEALS[1]), start: 1, cut: null, leave: 1 + A.enter + SERVE.loop.eat * 2 };
    const b: Visit = { table: "kafe_table_5", move: kafeDrinkMove(DRINKS[2]), start: a.leave + SERVE.exit + 4, cut: null, leave: a.leave + SERVE.exit + 4 + B.enter + SERVE.loop.sip * 2 };
    const log = run(service, [a, b], b.leave + 50);
    expect(jumps(log)).toEqual([]);
    expect(log[log.length - 1].robots.every((r) => r.job === null)).toBe(true);
  });
});
