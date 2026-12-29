import { describe, expect, it } from "vitest";
import { Actor, type ActorFrame } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { KAFE_ORDERS, SERVE, TABLE_CLOCK, TABLE_STATES, noteKafeOrder } from "../../src/anim/kits/kafe/plan";
import { kafeDrinkMove, kafeMealMove, timesOfMove } from "../../src/anim/kits/kafe/times";
import { spot } from "../../src/anim/spots";
import { angleGap } from "../../src/items/place";
import { buildService, isKitchen, type ServiceRobot } from "../../src/station/kafe/service";
import { installKafe } from "./fixture";
import { DRINKS, MEALS } from "./orders";
import { SERVED } from "../../src/items/meals";
import { BEVERAGES } from "../../src/items/beverages";

// Two café orders one after the other, as the server streams them (server/src/body/life_kafe.rs holds the server to
// the same streams): asked while seated, the second is handed over at the same table the moment the first ends
// (no exit, no sitting down, no walk); at another table, the guest stands, walks there and sits down again.
const recipe = installKafe();
const RATE = 60;
// A snap is a jump of decimetres in one frame; the house's own sitting and walking peak near 2.5 m/s.
const STEP = { move: 3 / RATE, turn: 0.25 };

const MEAL = kafeMealMove(SERVED.find((m) => m.id === "omelette")!);
const MEAL2 = kafeMealMove(MEALS[1]);
const HOT = kafeDrinkMove(BEVERAGES.find((b) => b.id === "latte")!);
const COLD = kafeDrinkMove(DRINKS.find((b) => b.served === "cold") ?? DRINKS[1]);

function trail(a: Actor, from: number, to: number): { t: number; f: ActorFrame }[] {
  const out: { t: number; f: ActorFrame }[] = [];
  for (let k = Math.ceil(from * RATE); k <= to * RATE; k++) out.push({ t: k / RATE, f: a.at(k / RATE) });
  return out;
}

function jumps(list: { t: number; f: ActorFrame }[]): string[] {
  const out: string[] = [];
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1].f;
    const b = list[i].f;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > STEP.move) out.push(`root moved ${d.toFixed(3)} m at ${list[i].t.toFixed(2)} (${a.move} → ${b.move})`);
    if (angleGap(a.heading, b.heading) > STEP.turn) out.push(`turned ${angleGap(a.heading, b.heading).toFixed(2)} at ${list[i].t.toFixed(2)}`);
    if (Math.abs(b.rootY - a.rootY) > 0.05) out.push(`dropped ${(b.rootY - a.rootY).toFixed(3)} m at ${list[i].t.toFixed(2)}`);
  }
  return out.slice(0, 6);
}

function guestAt(table: string): Actor {
  const s = spot(table);
  return new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
}

describe("café: a second order at the same table is handed over seated", () => {
  const pairs: [string, string][] = [
    [HOT, MEAL],
    [MEAL, COLD],
    [COLD, HOT],
    [MEAL, MEAL2],
  ];
  for (const [first, second] of pairs)
    it(`${first} then ${second}`, () => {
      const table = "kafe_table_6";
      const a = guestAt(table);
      const end = 1 + timesOfMove(first).enter + SERVE.loop.eat * 3;
      a.push({ type: "animation_start", start: 1, animation: first, item: table });
      a.push({ type: "animation_stop", at: end, animation: first });
      a.push({ type: "animation_start", start: end, animation: second, item: table });
      expect(jumps(trail(a, 0.5, end + 12))).toEqual([]);
      // Seated throughout: the root never leaves the seat around the hand-over, and the new move starts seated.
      const seat = a.at(end - 0.5);
      for (const { t, f } of trail(a, end - 0.5, end + 8)) expect(Math.hypot(f.x - seat.x, f.y - seat.y), `${t.toFixed(2)}`).toBeLessThan(0.01);
      const after = a.at(end + 0.01);
      expect(after.move).toBe(second);
      expect(after.phase).toBe("enter");
      const live = after.items.find((i) => i.id === table)!;
      expect(live.t).toBeGreaterThanOrEqual(move(second).seated! - 1e-6);
      expect(live.origin).toBeCloseTo(end - move(second).seated!, 6);
    });

  it("walks to another table when the next order is served there, and never snaps", () => {
    const a = guestAt("kafe_table_6");
    const end = 1 + timesOfMove(HOT).enter + SERVE.loop.sip * 2;
    const from = spot("kafe_table_6").stand;
    const to = spot("kafe_table_7").stand;
    const leave = end + move(HOT).exit;
    const walk = Math.hypot(to.x - from.x, to.y - from.y) / 1.2 + 0.5;
    a.push({ type: "animation_start", start: 1, animation: HOT, item: "kafe_table_6" });
    a.push({ type: "animation_stop", at: end, animation: HOT });
    a.push({ type: "actor_move", start: leave, duration: walk, path: [from, to], teleport: false, hold: 0 });
    a.push({ type: "animation_start", start: leave + walk, animation: MEAL, item: "kafe_table_7" });
    expect(jumps(trail(a, 0.5, leave + walk + 10))).toEqual([]);
    expect(a.at(leave + walk + 0.01).items.find((i) => i.id === "kafe_table_7")?.t ?? 0).toBeLessThan(0.1);
  });
});

describe("café: the kitchen starts an order the moment it is asked", () => {
  const robots = recipe.service.filter((r): r is ServiceRobot => !isKitchen(r));
  const zone = recipe.sections.find((x) => x.id === "kafe")!.box;

  it("makes a meal asked while the guest drinks, keeps the cup on the table and serves the meal on the move's clock", () => {
    TABLE_STATES.clear();
    KAFE_ORDERS.clear();
    const service = buildService(recipe.service, { zone });
    const table = "kafe_table_6";
    const owner = robots.find((r) => r.seats.some((s) => s.item === table))!.id;
    const drink = { start: 1, end: 1 + timesOfMove(HOT).enter + 40 };
    const asked = drink.start + timesOfMove(HOT).enter + 6;
    const seated = move(MEAL).seated!;
    const T = timesOfMove(MEAL);
    const origin = drink.end - seated;
    const base = { cycle: 0, k: 0, after: 0, lit: 0, flash: 0, lock: 0, actor: null, robot: false, stopped: null, cut: false };
    const log: { time: number; chef: string | null; pass: number; robot: { job: string | null; carrying: boolean; x: number; y: number }; left: number }[] = [];
    for (let k = 0; k <= (origin + T.enter + 5) * 30; k++) {
      const time = k / 30;
      if (time >= asked && !KAFE_ORDERS.size) noteKafeOrder({ activity_id: 7, status: "planned", item: table, animation: MEAL }, asked);
      if (time < drink.end) TABLE_STATES.set(table, { ...base, move: HOT, phase: time - drink.start < timesOfMove(HOT).enter ? "enter" : "loop", t: time - drink.start, started: drink.start, origin: drink.start, time } as never);
      else TABLE_STATES.set(table, { ...base, move: MEAL, phase: time - origin < T.enter ? "enter" : "loop", t: time - origin, started: drink.end, origin, time } as never);
      TABLE_CLOCK.time = time;
      TABLE_CLOCK.frame = TABLE_CLOCK.now;
      service.update(time, [{ x: spot(table).stand.x, y: spot(table).stand.y }]);
      const chef = service.kitchen().find((c) => c.who === "chef")!;
      const r = service.probe().find((p) => p.id === owner)!;
      log.push({ time, chef: chef.job, pass: chef.pass.length, robot: r, left: r.left });
    }
    const at = (t: number) => log[Math.round(t * 30)];
    expect(at(asked - 0.2).chef, "the cook waits for the order").toBeNull();
    expect(at(asked + 0.2).chef, "the cook starts the moment it is asked").toBe("prep");
    expect(asked + timesOfMove(MEAL).ready - SERVE.sit, "made while the guest still drinks").toBeLessThan(drink.end);
    expect(at(drink.end - 1).pass, "the meal waits on the pass").toBeGreaterThan(0);
    expect(at(drink.end + 1).left, "the cup stays on the table after the hand-over").toBeGreaterThan(0);
    expect(at(origin + T.handed - 0.2)).toMatchObject({ robot: { job: "serve", carrying: true } });
    expect(at(origin + T.handed + 1).pass, "taken off the pass").toBe(0);
    KAFE_ORDERS.clear();
  });

  it("drops an order asked while seated if it is cancelled before it is served", () => {
    TABLE_STATES.clear();
    KAFE_ORDERS.clear();
    const service = buildService(recipe.service, { zone });
    const table = "kafe_table_6";
    noteKafeOrder({ activity_id: 9, status: "planned", item: table, animation: MEAL }, 2);
    let mid: string | null = null;
    for (let k = 0; k <= 40 * 30; k++) {
      const time = k / 30;
      if (time >= 10) noteKafeOrder({ activity_id: 9, status: "cancelled", item: table, animation: MEAL }, 10);
      TABLE_CLOCK.time = time;
      service.update(time, []);
      if (Math.abs(time - 6) < 1e-9) mid = service.kitchen().find((c) => c.who === "chef")!.job;
    }
    expect(mid).toBe("prep");
    const chef = service.kitchen().find((c) => c.who === "chef")!;
    expect(chef.job).toBeNull();
    expect(chef.pass).toEqual([]);
    KAFE_ORDERS.clear();
  });
});

describe("café: the sounds of an order handed over seated", () => {
  it("plays no chair for the second order and sets it down on the move's own clock", async () => {
    const { sfxRig, warm } = await import("../sfx/fake");
    const { seenOf } = await import("../../src/sfx/start");
    const { KAFE_SOUND } = await import("../../src/sfx/kafe");
    const r = sfxRig();
    await warm(r.bank, ["chair-sit", "cup-set", "glass-set", "sip", "cutlery-1", "cutlery-2", "cutlery-3", "chew-soft"]);
    const table = "kafe_table_6";
    const a = guestAt(table);
    const end = 1 + timesOfMove(HOT).enter + 8;
    a.push({ type: "animation_start", start: 1, animation: HOT, item: table });
    a.push({ type: "animation_stop", at: end, animation: HOT });
    a.push({ type: "animation_start", start: end, animation: MEAL, item: table });
    const chairs: number[] = [];
    const sets: number[] = [];
    const T = timesOfMove(MEAL);
    const origin = end - move(MEAL).seated!;
    const count = (id: string) => r.played().filter((x) => x === id).length;
    for (let t = 0; t <= origin + T.handed + 2; t += 1 / 30) {
      const before = { chair: count("chair-sit"), set: count(KAFE_SOUND.set.plate.sound) };
      r.director.frame([seenOf("agent", a.at(t))], [], t);
      if (count("chair-sit") > before.chair) chairs.push(t);
      if (count(KAFE_SOUND.set.plate.sound) > before.set && t > end) sets.push(t);
    }
    expect(chairs.filter((t) => t > end), "no chair: the guest never stands up or sits down again").toEqual([]);
    expect(sets.length, "set down once (a cue rebuilt every frame would play every frame)").toBe(1);
    expect(Math.abs(sets[0] - (origin + T.handed))).toBeLessThan(0.1);
  });
});
