import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { KAFE_ORDERS, SERVE, TABLE_CLOCK, TABLE_STATES, noteKafeOrder } from "../../src/anim/kits/kafe/plan";
import { kafeDrinkMove, kafeMealMove, timesOfMove } from "../../src/anim/kits/kafe/times";
import { spot } from "../../src/anim/spots";
import { BEVERAGES } from "../../src/items/beverages";
import { SERVED } from "../../src/items/meals";
import { SnapWatch } from "../../src/live/snaps";
import { HitchWatch } from "../../src/live/hitch";
import { knownHitch } from "../anim/hitches";
import type { HitchReport } from "../../src/protocol/HitchReport";
import type { SnapReport } from "../../src/protocol/SnapReport";
import { kafeScene } from "../../src/station/kafe";
import { station } from "../../src/station/layout";
import { buildService } from "../../src/station/kafe/service";
import { installKafe } from "./fixture";

// The café's robots report to the screen's snap log (VenueLayer.roots, live/snaps.ts), and over whole visits
// (a drink with a meal asked while seated, then a visit at another table cut while the order is on its way) the
// detector never sees one of them jump.
const recipe = installKafe();
const zone = recipe.sections.find((x) => x.id === "kafe")!.box;
const HOT = kafeDrinkMove(BEVERAGES.find((b) => b.id === "latte")!);
const MEAL = kafeMealMove(SERVED.find((m) => m.id === "omelette")!);
const COLD = kafeDrinkMove(BEVERAGES.find((b) => b.served === "cold")!);
const base = { cycle: 0, k: 0, after: 0, lit: 0, flash: 0, lock: 0, actor: null, robot: false, stopped: null, cut: false };

describe("café robots in the snap and hitch logs", () => {
  it("names every Kafe sokak robot in the venue layer's roots: the café's, the restaurant's and the bar's", () => {
    const layer = kafeScene(station.venues.find((v) => v.id === "kafe")!);
    layer.update?.(0, 0, []);
    const ids = (layer.roots?.() ?? []).map((r) => r.id).sort();
    expect(ids).toEqual([
      "bar_robot",
      "bar_tender",
      "kafe_barista",
      "kafe_chef",
      "kafe_robot_east",
      "kafe_robot_terrace",
      "kafe_robot_west",
      "restoran_barista",
      "restoran_chef",
      "restoran_robot_garden",
      "restoran_robot_hall",
      "restoran_robot_west",
    ]);
  });

  it("never sees a café robot jump or hitch through chained orders, a cut and the clearing", () => {
    TABLE_STATES.clear();
    KAFE_ORDERS.clear();
    const service = buildService(recipe.service, { zone });
    const reports: SnapReport[] = [];
    const walked = new Map<string, number>();
    const last = new Map<string, { x: number; y: number }>();
    const snaps = new SnapWatch((r) => reports.push(r), () => ({ teleport: false, activity: "eat", reconnectMs: 1e9, returnMs: 1e9 }));
    const hitched: HitchReport[] = [];
    const hitches = new HitchWatch((r) => hitched.push(r), () => ({ teleport: false, activity: "eat", reconnectMs: 1e9, returnMs: 1e9 }));
    const a = { table: "kafe_table_6", start: 1, end: 1 + timesOfMove(HOT).enter + 30 };
    const asked = a.start + timesOfMove(HOT).enter + 4;
    const seated = move(MEAL).seated!;
    const origin = a.end - seated;
    const M = timesOfMove(MEAL);
    const leaveMeal = origin + M.enter + SERVE.loop.eat * 2;
    const b = { table: "kafe_table_14", start: leaveMeal + SERVE.exit + 2 };
    const cutB = b.start + timesOfMove(COLD).set - 4;
    const until = cutB + 60;
    for (let k = 0; k <= until * 60; k++) {
      const time = k / 60;
      if (time >= asked && !KAFE_ORDERS.size) noteKafeOrder({ activity_id: 3, status: "planned", item: a.table, animation: MEAL }, asked);
      if (time < a.start) TABLE_STATES.delete(a.table);
      else if (time < a.end) TABLE_STATES.set(a.table, { ...base, move: HOT, phase: time - a.start < timesOfMove(HOT).enter ? "enter" : "loop", t: time - a.start, started: a.start, origin: a.start, time } as never);
      else if (time < leaveMeal) TABLE_STATES.set(a.table, { ...base, move: MEAL, phase: time - origin < M.enter ? "enter" : "loop", t: time - origin, started: a.end, origin, time } as never);
      else if (time < leaveMeal + SERVE.exit) TABLE_STATES.set(a.table, { ...base, move: MEAL, phase: "exit", t: time - leaveMeal, started: a.end, origin, stopped: { phase: "loop", t: 0 }, time } as never);
      else TABLE_STATES.set(a.table, { ...base, move: null, phase: "idle", t: 0, time } as never);
      if (time >= b.start && time < cutB) TABLE_STATES.set(b.table, { ...base, move: COLD, phase: "enter", t: time - b.start, started: b.start, origin: b.start, time } as never);
      else if (time >= cutB && time < cutB + 1) TABLE_STATES.set(b.table, { ...base, move: COLD, phase: "exit", t: ((time - cutB) / 1) * SERVE.exit, cut: true, started: b.start, origin: b.start, stopped: { phase: "enter", t: cutB - b.start }, time } as never);
      else if (time >= cutB + 1) TABLE_STATES.set(b.table, { ...base, move: null, phase: "idle", t: 0, time } as never);
      TABLE_CLOCK.time = time;
      TABLE_CLOCK.frame = TABLE_CLOCK.now;
      const guest = time < leaveMeal + SERVE.exit ? spot(a.table).stand : time < cutB + 2 ? spot(b.table).stand : { x: zone[2] + 6, y: zone[3] + 6 };
      service.update(time, [guest]);
      for (const r of service.roots()) {
        snaps.see(`venue:${r.id}`, time, r);
        hitches.see(`venue:${r.id}`, time, r);
        const p = last.get(r.id);
        if (p) walked.set(r.id, (walked.get(r.id) ?? 0) + Math.hypot(r.x - p.x, r.y - p.y));
        last.set(r.id, r);
      }
    }
    // Every episode still open is logged too (the detector logs an episode once it ends).
    snaps.settle(Infinity);
    hitches.settle(Infinity);
    // The visits really moved them: the cook, the barista and both tables' service robots.
    for (const id of ["kafe_chef", "kafe_barista", "kafe_robot_west", "kafe_robot_terrace"]) expect(walked.get(id) ?? 0, id).toBeGreaterThan(5);
    expect(reports.slice(0, 5).map((r) => `${r.actor} ${r.kind} ${r.distance_m.toFixed(3)} m`)).toEqual([]);
    expect(hitched.filter((r) => !knownHitch(`${r.actor}: hitch ${r.kind} ${r.part}`)).slice(0, 8).map((r) => `${r.actor} ${r.kind} ${r.part} ${r.value.toFixed(1)} over ${r.limit.toFixed(1)}`)).toEqual([]);
    KAFE_ORDERS.clear();
  });
});
