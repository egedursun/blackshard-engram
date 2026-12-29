import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { KAFE_ORDERS, SERVE, TABLE_CLOCK, TABLE_STATES, noteKafeOrder } from "../../src/anim/kits/kafe/plan";
import { kafeDrinkMove, kafeMealMove, timesOfMove } from "../../src/anim/kits/kafe/times";
import { spot } from "../../src/anim/spots";
import { BEVERAGES } from "../../src/items/beverages";
import { SERVED } from "../../src/items/meals";
import { CLOCK, ServerClock } from "../../src/live/clock";
import { LiveState } from "../../src/live/state";
import type { ServerEvent } from "../../src/protocol";
import { buildService, isKitchen, type Service, type ServiceEntry, type ServiceRobot } from "../../src/station/kafe/service";
import { RESTORAN_SERVED } from "../../src/anim/kits/kafe/plan";
import { restoranDrinkMove, restoranMealMove } from "../../src/anim/kits/kafe/guest";
import { installKafeSokak, isPart } from "../restoran/fixture";
import { rule } from "../rules";
import { useStation } from "../station-setup";
import { PARK_STATES } from "../../src/anim/kits/park/states";
import { station } from "../../src/station/layout";
import { buildBuffet } from "../../src/station/park/buffet";
import { data, type Scenario } from "./boundary";
import { snapshotOf } from "./screen";

// The catch-up rule (src/live/catchup.ts): a window hidden for a while and brought back never shows any actor
// playing the missed time faster, nor snapping while the screen draws. Every actor kind: the engram and the robots
// of the real server's streams (played through the real LiveState, with events delivered while hidden or held back
// until the return, as a throttled background window does), and the venue robots (the café service, which the
// restaurant and the bar run too). From the first frame after the return, no root moves more than one frame's step.

const FPS = rule("FRAME_HZ");
const STEP = rule("ROOT_FRAME_MM") / 1000;
const DT = 1000 / FPS;
const HIDDEN = [3_000, 20_000];

function timeOf(e: ServerEvent): number {
  if (e.type === "animation_stop") return e.at;
  if (e.type === "actor_move" || e.type === "actor_teleport" || e.type === "animation_start") return e.start;
  return 0;
}

// When the server sent each event: right before the first snapshot that already counts it, else at its own time.
function arrivals(s: Scenario): number[] {
  return s.events.map((e, i) => {
    const v = s.views.find((x) => x.seen > i);
    return v ? Math.min(v.at, Math.max(0, timeOf(e))) : timeOf(e);
  });
}

function returned(s: Scenario, hideAt: number, hidden: number, held: boolean): string[] {
  let local = 0;
  const clock = new ServerClock(() => local);
  clock.sample(0, 0);
  const live = new LiveState(clock);
  const first = s.views[0];
  live.event({ ...(snapshotOf(first.actors) as Extract<ServerEvent, { type: "snapshot" }>), docks: first.docks });
  const when = arrivals(s);
  const order = s.events.map((_, i) => i).sort((a, b) => when[a] - when[b] || a - b);
  const end = Math.max(...when, ...s.events.map(timeOf)) + 8_000;
  const back = hideAt + hidden;
  let next = 0;
  let hiddenNow = false;
  const prev = new Map<string, { x: number; y: number; o: number }>();
  const out: string[] = [];
  for (local = 0; local <= end; local += DT) {
    if (!hiddenNow && local >= hideAt && local < back) {
      hiddenNow = true;
      live.visibility(false);
    }
    if (hiddenNow && local >= back) {
      hiddenNow = false;
      live.visibility(true);
      prev.clear();
    }
    while (next < order.length && when[order[next]] <= local && !(held && hiddenNow)) live.event(s.events[order[next++]]);
    if (hiddenNow) continue;
    live.drew();
    const t = live.time();
    for (const c of live.feed.visible(t)) {
      const f = c.actor.frameAt(t);
      const p = prev.get(c.name);
      if (p && f.opacity > 0.99 && p.o > 0.99 && local >= back && local < back + 10_000) {
        const d = Math.hypot(f.x - p.x, f.y - p.y);
        if (d > STEP + 1e-6 && !out.some((x) => x.startsWith(c.name))) out.push(`${c.name}: ${d.toFixed(2)} m in a frame ${((local - back) / 1000).toFixed(2)} s after the return`);
      }
      prev.set(c.name, { x: f.x, y: f.y, o: f.opacity });
    }
  }
  return out;
}

describe("a window hidden and brought back never fast-forwards an engram or a robot of the server's streams", () => {
  const picked = data.scenarios.filter((_, i) => i % 9 === 0);
  it("has streams with walks to hide across", () => {
    expect(picked.length).toBeGreaterThan(100);
  });
  for (const hidden of HIDDEN)
    for (const held of [false, true])
      it(`hidden ${hidden / 1000} s ${held ? "with its events held back until the return" : "while its events arrive"}`, () => {
        const found: string[] = [];
        // Hidden from just before each request (every snapshot the server recorded marks one), so the hidden span
        // covers walks, exits, cuts and chained orders.
        for (const s of picked)
          for (const v of s.views.slice(1, 4))
            for (const p of returned(s, Math.max(0, v.at - 1_500), hidden, held)) found.push(`${s.name} hidden at ${(v.at / 1000).toFixed(1)} s · ${p}`);
        expect(found).toEqual([]);
      }, 600_000);
});

describe("the venue robots after a hidden window, and through job changes in view", () => {
  const recipe = installKafeSokak();
  const venues: { name: string; entries: ServiceEntry[]; options: Parameters<typeof buildService>[1]; hot: string; meal: string }[] = [
    { name: "café", entries: recipe.service.filter(isPart("kafe_")) as ServiceEntry[], options: {}, hot: kafeDrinkMove(BEVERAGES.find((b) => b.id === "latte")!), meal: kafeMealMove(SERVED.find((m) => m.id === "omelette")!) },
    { name: "restaurant", entries: recipe.service.filter(isPart("restoran_")) as ServiceEntry[], options: { name: "restoran", reach: RESTORAN_SERVED.reach }, hot: restoranDrinkMove(BEVERAGES.find((b) => b.id === "latte")!), meal: restoranMealMove(SERVED.find((m) => m.id === "omelette")!) },
  ];
  const base = { cycle: 0, k: 0, after: 0, lit: 0, flash: 0, lock: 0, actor: null, robot: false, stopped: null, cut: false };

  // A latte, then an omelette asked while seated, at a robot's nearest table, and a second guest's latte at its
  // farthest one; the window is hidden from `hide` for `gap` seconds (no frames drawn), covering the order changes.
  function visit(service: Service, entries: ServiceEntry[], HOT: string, MEAL: string, hide: number, gap: number): string[] {
    TABLE_STATES.clear();
    KAFE_ORDERS.clear();
    const robot = entries.find((e): e is ServiceRobot => !isKitchen(e))!;
    const a = { table: robot.seats[0].item, start: 1, end: 1 + timesOfMove(HOT).enter + 30 };
    const asked = a.start + timesOfMove(HOT).enter + 4;
    const origin = a.end - move(MEAL).seated!;
    const M = timesOfMove(MEAL);
    const leave = origin + M.enter + SERVE.loop.eat * 2;
    const b = { table: robot.seats[robot.seats.length - 1].item, start: asked + 2 };
    const prev = new Map<string, { x: number; y: number }>();
    const out: string[] = [];
    for (let k = 0; k <= (leave + SERVE.exit + 20) * FPS; k++) {
      const time = k / FPS;
      if (time >= asked && !KAFE_ORDERS.size) noteKafeOrder({ activity_id: 3, status: "planned", item: a.table, animation: MEAL }, asked);
      if (time < a.start) TABLE_STATES.delete(a.table);
      else if (time < a.end) TABLE_STATES.set(a.table, { ...base, move: HOT, phase: time - a.start < timesOfMove(HOT).enter ? "enter" : "loop", t: time - a.start, started: a.start, origin: a.start, time } as never);
      else if (time < leave) TABLE_STATES.set(a.table, { ...base, move: MEAL, phase: time - origin < M.enter ? "enter" : "loop", t: time - origin, started: a.end, origin, time } as never);
      else if (time < leave + SERVE.exit) TABLE_STATES.set(a.table, { ...base, move: MEAL, phase: "exit", t: time - leave, started: a.end, origin, stopped: { phase: "loop", t: 0 }, time } as never);
      else TABLE_STATES.set(a.table, { ...base, move: null, phase: "idle", t: 0, time } as never);
      if (time >= b.start) TABLE_STATES.set(b.table, { ...base, move: HOT, phase: time - b.start < timesOfMove(HOT).enter ? "enter" : "loop", t: time - b.start, started: b.start, origin: b.start, time } as never);
      if (time >= hide && time < hide + gap) {
        prev.clear();
        continue;
      }
      TABLE_CLOCK.time = time;
      TABLE_CLOCK.frame = TABLE_CLOCK.now;
      service.update(time, [spot(a.table).stand, spot(b.table).stand]);
      for (const r of service.roots()) {
        const p = prev.get(r.id);
        const d = p ? Math.hypot(r.x - p.x, r.y - p.y) : 0;
        if (d > STEP + 1e-6 && !out.some((x) => x.startsWith(r.id))) out.push(`${r.id}: ${d.toFixed(2)} m in a frame at ${time.toFixed(2)} s`);
        prev.set(r.id, r);
      }
    }
    KAFE_ORDERS.clear();
    return out;
  }

  for (const v of venues) {
    it(`${v.name}: draws the present after the return, with no glide racing through the missed time`, () => {
      const found: string[] = [];
      for (const gap of [3, 20]) for (const hide of [8, 30, 40]) found.push(...visit(buildService(v.entries, v.options), v.entries, v.hot, v.meal, hide, gap).map((x) => `hidden ${gap} s from ${hide} s: ${x}`));
      expect(found).toEqual([]);
    });
    it(`${v.name}: glides at walk pace through every job change while the window is shown`, () => {
      expect(visit(buildService(v.entries, v.options), v.entries, v.hot, v.meal, Infinity, 0)).toEqual([]);
    });
  }

  it("the drawing clock follows a new server offset at its slew, and takes it at once after an unseen gap", () => {
    let local = 1000;
    const clock = new ServerClock(() => local);
    clock.sample(5000, 1000);
    expect(clock.smooth()).toBe(5000);
    clock.sample(5400, 1000 + DT);
    local += DT;
    const a = clock.smooth();
    expect(a - (local + 4000)).toBeLessThanOrEqual(DT * CLOCK.slew + 1e-9);
    local += 2000;
    expect(clock.smooth()).toBe(clock.now());
  });
});

// The park's buffet robot (station/park/buffet.ts) packs a picnic and then fills a thermos, driven by the park items'
// live states (anim/kits/park/states.ts) the way the café's robots follow their tables. Hidden mid-order, it draws the
// present on the return; shown, it never moves faster than a frame's step, through the change from one order to the
// next as well.
describe("the park buffet robot after a hidden window, and through its orders in view", () => {
  useStation();
  const park = station.venues.find((v) => v.id === "park")!;
  const PICNIC = "park_picnic.omelette";
  const THERMOS = "park_thermos.green_tea";
  const base = { cycle: 0, k: 0, after: 0, lit: 0, flash: 0, lock: 0, actor: null, robot: false, stopped: null, cut: false };

  function visit(hide: number, gap: number): string[] {
    PARK_STATES.clear();
    const buffet = buildBuffet(park, { reducedMotion: false });
    const P = move(PICNIC);
    const T = move(THERMOS);
    const a = { item: "park_picnic_1", start: 1, leave: 1 + P.enter + P.loop * 3 };
    const b = { item: "park_bench_1", start: a.leave + P.exit + 2, leave: a.leave + P.exit + 2 + T.enter + T.loop * 2 };
    const end = b.leave + T.exit + 20;
    const state = (m: typeof P, id: string, o: { start: number; leave: number }, time: number) => {
      if (time < o.start) return PARK_STATES.delete(id);
      if (time < o.leave) {
        const t = time - o.start;
        return PARK_STATES.set(id, { ...base, move: id === a.item ? PICNIC : THERMOS, phase: t < m.enter ? "enter" : "loop", t: t < m.enter ? t : (t - m.enter) % m.loop, cycle: t < m.enter ? 0 : Math.floor((t - m.enter) / m.loop), started: o.start, origin: o.start, time } as never);
      }
      if (time < o.leave + m.exit) return PARK_STATES.set(id, { ...base, move: id === a.item ? PICNIC : THERMOS, phase: "exit", t: time - o.leave, started: o.start, origin: o.start, stopped: { phase: "loop", t: 0 }, time } as never);
      return PARK_STATES.set(id, { ...base, move: null, phase: "idle", t: 0, time } as never);
    };
    let prev: { x: number; y: number } | null = null;
    let walked = 0;
    const out: string[] = [];
    for (let k = 0; k <= end * FPS; k++) {
      const time = k / FPS;
      state(P, a.item, a, time);
      state(T, b.item, b, time);
      if (time >= hide && time < hide + gap) {
        prev = null;
        continue;
      }
      buffet.update?.(time, DT / 1000, []);
      for (const r of buffet.roots?.() ?? []) {
        const d = prev ? Math.hypot(r.x - prev.x, r.y - prev.y) : 0;
        if (d > STEP + 1e-6 && !out.length) out.push(`${r.id}: ${d.toFixed(2)} m in a frame at ${time.toFixed(2)} s`);
        walked += d;
        prev = { x: r.x, y: r.y };
      }
    }
    PARK_STATES.clear();
    // The robot really works both orders (rack, prep line, counter and back), so the check has motion to hold.
    if (gap === 0 && walked < 4) out.push(`the robot only moved ${walked.toFixed(2)} m`);
    return out;
  }

  it("draws the present after the return, with no glide racing through the missed time", () => {
    const found: string[] = [];
    for (const gap of [3, 20]) for (const hide of [6, 20, 45, 90]) found.push(...visit(hide, gap).map((x) => `hidden ${gap} s from ${hide} s: ${x}`));
    expect(found).toEqual([]);
  });

  it("moves at walk pace through both orders and the change between them while the window is shown", () => {
    expect(visit(Infinity, 0)).toEqual([]);
  });
});
