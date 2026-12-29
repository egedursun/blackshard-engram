import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { solve, type Frame, type Held } from "../../src/anim/frame";
import { move } from "../../src/anim/kits";
import { prepSeconds } from "../../src/anim/kits/bar/moves";
import { sampleAt } from "../../src/anim/kits/bar/common";
import { seatGeo } from "../../src/anim/kits/barsokak/guest";
import { SEAT_BAR, STREET_BAR, TENDER, counterMove, tableMove } from "../../src/anim/kits/barsokak/plan";
import { clearFrame, clearSeconds, deliveryOf, moveSeconds, prepAt, serveAfter, serveSeconds, stationGeo, tenderBeats, tenderPrep, type Delivery } from "../../src/anim/kits/barsokak/tender";
import { stoolTimes, tableTimes } from "../../src/anim/kits/barsokak/times";
import { loadAt, passYaw, railOf, serveFrame, type Rail } from "../../src/anim/kits/kafe/robot";
import { BAR_MOVE, type BarGeo } from "../../src/anim/kits/bar/common";
import { toCam } from "../../src/anim/kits/private/util";
import { spot } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildRobotRig } from "../../src/character/robot";
import { DRINKS, type Drink } from "../../src/items/drinks";
import { TABLE_H } from "../../src/items/salon";
import { angleGap } from "../../src/items/place";
import { stationPlacements } from "../../src/station/registry";
import { partsOut, type TenderEntry } from "../../src/station/barsokak/service";
import type { ServiceRobot } from "../../src/station/kafe/service";
import { aabbOf, REACH_TOL, runFor, staticSolids } from "../anim/harness";
import { intersects, partsOf } from "../obb";
import { shrink } from "../models";
import { installKafeSokak } from "../restoran/fixture";

const recipe = installKafeSokak();
const TE = recipe.service.find((e) => "bar" in e) as TenderEntry;
const WAITER = recipe.service.find((e) => e.id === "bar_robot") as ServiceRobot;
const station = spot(TE.bar.station);
const shelf = stationPlacements().find((p) => p.kind === "barsokak arka rafi") ?? null;
const G: BarGeo = stationGeo(station, shelf);

// One drink per ritual (the house bar's eight ways of making a drink) and the beer from the tap.
const RITUALS: Drink[] = [...new Map(DRINKS.map((d) => [`${d.ritual}:${d.touch}`, d])).values()];

const stoolOf = (item: string): Delivery => {
  const g = seatGeo(spot(item), "counter");
  return deliveryOf(G, g.guest, g.seat.heading);
};

const railFor = (table: string): Rail => {
  const s = WAITER.seats.find((x) => x.item === table)!;
  const sp = spot(table);
  const g = seatGeo(sp, "table");
  return railOf(s.route, WAITER.pass, [sp.lookAt.x, TABLE_H, sp.lookAt.y], g.guest, g.seat.heading, 9.0);
};

const passOf = (table: string): Delivery => {
  const rail = railFor(table);
  return deliveryOf(G, rail.pass, passYaw(rail));
};

// The bartender's frame `since` the guest began to mount, for one delivery.
function tenderAt(d: Drink, del: Delivery, since: number): { frame: Frame; set: Held[]; carrying: boolean } {
  const s = since - SEAT_BAR.mount;
  const prep = tenderPrep(G, d);
  if (s < prep) return { frame: prepAt(G, d, Math.max(0, s), del.yaw), set: [], carrying: false };
  const r = serveAfter(G, d, del, s - prep, since);
  return { frame: r.frame, set: r.set, carrying: r.carrying };
}

const glassOf = (held: Held[]) => held.find((h) => /^bar\.(drink|glass)\./.test(h.kind));
const gap = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const yawOf = (h: Held, heading: number) => heading + (h.rot?.[1] ?? 0);

describe("the bar: the bartender makes every drink with the house bar's ritual", () => {
  it("takes exactly as long as the house bar takes for the drink, so every stool's timing matches the guest's move", () => {
    for (const d of DRINKS) {
      expect(tenderPrep(G, d), d.id).toBeCloseTo(prepSeconds(d), 9);
      expect(move(counterMove(d)).enter, d.id).toBeCloseTo(stoolTimes(d).enter, 9);
      expect(move(tableMove(d)).enter, d.id).toBeCloseTo(tableTimes(d).enter, 9);
      expect(move(counterMove(d)).seated).toBe(SEAT_BAR.mount);
    }
  });

  it("reaches every stool and the pass within its fixed walk, so every glass lands on time", () => {
    for (const s of TE.bar.stools) expect(moveSeconds(G, stoolOf(s.item)), s.item).toBeLessThanOrEqual(TENDER.budget);
    for (const t of WAITER.seats) expect(moveSeconds(G, passOf(t.item)), t.item).toBeLessThanOrEqual(TENDER.budget);
  });

  it("takes the tool it works with off the counter: the counter hides it exactly while it is in hand", () => {
    for (const d of RITUALS) {
      const beats = tenderBeats(G, d);
      for (let s = 0; s < tenderPrep(G, d); s += 0.1) {
        const sm = sampleAt(beats, s);
        const f = prepAt(G, d, s, 0);
        const out = partsOut(beats, s);
        for (const p of [sm.inR, sm.inL]) {
          if (!p || !/^bar\.(shaker|mixing|spoon|jug|scoop)$/.test(p.kind)) continue;
          expect(out.out.size, `${d.id} ${p.kind} at ${s.toFixed(1)}`).toBeGreaterThan(0);
          expect(f.held.some((h) => h.kind === p.kind), `${d.id}: the ${p.kind} is in hand at ${s.toFixed(1)}`).toBe(true);
        }
        if (sm.bottle !== null) expect(out.bottle).toBe(sm.bottle);
      }
    }
  });
});

describe("the bar: one continuous glass from the ritual to the guest", () => {
  const stools = TE.bar.stools.map((s) => s.item);
  it("is made, picked up, carried and set down without a jump, and the guest takes it where it was set", () => {
    const problems: string[] = [];
    for (const d of RITUALS)
      for (const item of stools) {
        const del = stoolOf(item);
        const T = stoolTimes(d);
        let last: { at: number[]; yaw: number } | null = null;
        const rate = 30;
        for (let k = Math.ceil(T.ready * rate) - 2; k <= T.handed * rate; k++) {
          const t = k / rate;
          const r = tenderAt(d, del, t);
          const g = glassOf(r.frame.held) ?? glassOf(r.set);
          if (!g) continue;
          const heading = glassOf(r.frame.held) ? r.frame.heading : 0;
          const at = g.at!;
          const yaw = yawOf(g, heading);
          if (last) {
            if (gap(at, last.at) > 2.4 / rate) problems.push(`${item} ${d.id}: the glass jumps ${gap(at, last.at).toFixed(3)} m at ${t.toFixed(2)}`);
            if (Math.abs(Math.atan2(Math.sin(yaw - last.yaw), Math.cos(yaw - last.yaw))) > 0.2) problems.push(`${item} ${d.id}: the glass turns at ${t.toFixed(2)}`);
          }
          last = { at, yaw };
        }
        // Set down at the guest's spot at SET, turned the way the guest's own copy stands.
        const set = tenderAt(d, del, T.set + 0.01);
        const g = glassOf(set.frame.held)!;
        if (!g || gap(g.at!, del.at) > 2e-3) problems.push(`${item} ${d.id}: not on the guest's spot at SET`);
        const run = runFor(move(counterMove(d)), item);
        const guest = glassOf(run.actor.at(T.handed + 0.05).frame.held);
        const after = tenderAt(d, del, T.handed + 0.05).set[0];
        if (!guest || gap(guest.at!, after.at!) > 2e-3) problems.push(`${item} ${d.id}: the guest's glass is not where the bartender let go`);
        else {
          const dy = yawOf(guest, run.actor.at(T.handed + 0.05).heading) - yawOf(after, 0);
          if (Math.abs(Math.atan2(Math.sin(dy), Math.cos(dy))) > 1e-3) problems.push(`${item} ${d.id}: the glass turns at the hand-over`);
        }
        if (glassOf(run.actor.at(T.set - 0.05).frame.held)) problems.push(`${item} ${d.id}: the guest has the glass before it is set down`);
      }
    expect(problems.slice(0, 12)).toEqual([]);
  });

  it("puts a high-table order on the pass where the waiter takes it, turned the way the waiter carries it", () => {
    const problems: string[] = [];
    for (const d of RITUALS)
      for (const s of WAITER.seats) {
        const rail = railFor(s.item);
        const del = passOf(s.item);
        const T = tableTimes(d);
        const order = { kind: "bar" as const, drink: d };
        const load = loadAt(rail, order);
        if (load < T.ready - 1e-9) problems.push(`${s.item} ${d.id}: taken off the pass before it stands there`);
        const on = tenderAt(d, del, T.ready + 0.01).set[0];
        const taken = serveFrame(rail, order, load + 1e-3, 0).frame;
        const held = glassOf(taken.held);
        if (!on || !held) {
          problems.push(`${s.item} ${d.id}: nothing on the pass`);
          continue;
        }
        if (gap(on.at!, held.at!) > 2e-3) problems.push(`${s.item} ${d.id}: the waiter takes it ${gap(on.at!, held.at!).toFixed(3)} m from where it stands`);
        const dy = yawOf(on, 0) - yawOf(held, taken.heading);
        if (Math.abs(Math.atan2(Math.sin(dy), Math.cos(dy))) > 1e-3) problems.push(`${s.item} ${d.id}: turned on the pick-up`);
      }
    expect(problems.slice(0, 12)).toEqual([]);
  });
});

describe("the bar: the bartender moves continuously, holds what it moves and faces the counter", () => {
  const rate = 60;
  it("never jumps or snaps round, and its hands stay on the glass", () => {
    const problems: string[] = [];
    for (const d of RITUALS)
      for (const del of [stoolOf(TE.bar.stools[0].item), stoolOf(TE.bar.stools[TE.bar.stools.length - 1].item), passOf(WAITER.seats[0].item)]) {
        const prep = tenderPrep(G, d);
        const span = SEAT_BAR.mount + prep + serveSeconds(G, del) + 0.5;
        let prev: Frame | null = null;
        for (let k = 0; k <= span * rate; k++) {
          const t = k / rate;
          const f = tenderAt(d, del, t).frame;
          if (prev) {
            const dd = Math.hypot(f.x - prev.x, f.y - prev.y);
            if (dd > 2.4 / rate) problems.push(`${d.id}: root moves ${dd.toFixed(3)} m at ${t.toFixed(2)}`);
            if (angleGap(f.heading, prev.heading) > 0.2) problems.push(`${d.id}: turns at ${t.toFixed(2)}`);
          }
          prev = f;
          // The ritual's own hand work is the house bar's, gated with it (tests/anim/pour-bar, sweep-bar); from the
          // moment the drink is ready the hands are the bartender's own.
          if (t < SEAT_BAR.mount + prep) continue;
          const sol = solve(f, null);
          for (const side of ["L", "R"] as const) {
            const h = f.hands[side];
            if (!h || h.w < 0.999) continue;
            if ((sol.reach[side] ?? 0) > REACH_TOL) problems.push(`${d.id}: hand ${side} misses by ${(sol.reach[side] ?? 0).toFixed(3)} at ${t.toFixed(2)}`);
          }
        }
        // Setting the glass down it faces the counter.
        const T = stoolTimes(d);
        for (let t = T.arrive; t <= T.arrive + TENDER.place; t += 0.1) {
          const f = tenderAt(d, del, t).frame;
          expect(angleGap(f.heading, station.look), `${d.id} at ${t.toFixed(1)}`).toBeLessThan(1e-3);
        }
      }
    expect([...new Set(problems)].slice(0, 12)).toEqual([]);
  });

  it("clears a glass a guest left: walks over, takes it, walks back and puts it in the washer, continuously", () => {
    const problems: string[] = [];
    const d = RITUALS[0];
    for (const s of TE.bar.stools) {
      const del = stoolOf(s.item);
      let prev: Frame | null = null;
      const span = clearSeconds(G, del);
      for (let k = 0; k <= span * rate; k++) {
        const f = clearFrame(G, d, del, 0.6, k / rate, k / rate).frame;
        if (prev && Math.hypot(f.x - prev.x, f.y - prev.y) > 2.4 / rate) problems.push(`${s.item}: root jumps at ${(k / rate).toFixed(2)}`);
        prev = f;
        const sol = solve(f, null);
        const h = f.hands.R;
        if (h && h.w > 0.999 && (sol.reach.R ?? 0) > REACH_TOL) problems.push(`${s.item}: hand misses by ${(sol.reach.R ?? 0).toFixed(3)} at ${(k / rate).toFixed(2)}`);
      }
    }
    expect(problems.slice(0, 12)).toEqual([]);
  });
});

function bodySolids(root: THREE.Object3D): { name: string; parts: ReturnType<typeof partsOf> }[] {
  root.updateMatrixWorld(true);
  const out: { name: string; parts: ReturnType<typeof partsOf> }[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) out.push({ name: m.parent?.name ?? "robot", parts: partsOf(m).map((p) => shrink(p, 0.008)) });
  });
  return out;
}

describe("the bar: the bartender never clips the counter, the back bar or the bottle cabinets", () => {
  const rig = buildRobotRig();
  const props = staticSolids([23.0 - 3.733, 17.6 - 43.73, 35.0 - 3.733, 20.0 - 43.73], new Set());
  // The hands work on the counter top and the shelf's bottles by design.
  const touch = /^(bar\.(top|edge|mat|drip|tap\..*|ice\..*|garnish.*|under.*)|barshelf\.(bottle|tier|trim|top)|barsokak\.cab\.(shelf|top))$/;
  for (const item of [TE.bar.stools[0].item, TE.bar.stools[TE.bar.stools.length - 1].item, "pass"])
    it(item, () => {
      const problems = new Set<string>();
      const d = RITUALS.find((x) => x.ritual === "shaken")!;
      const del = item === "pass" ? passOf(WAITER.seats[0].item) : stoolOf(item);
      const span = SEAT_BAR.mount + tenderPrep(G, d) + serveSeconds(G, del);
      for (let t = SEAT_BAR.mount + tenderPrep(G, d) - 1; t <= span; t += 1 / 15) {
        const sol = solve(tenderAt(d, del, t).frame, null);
        rig.root.position.set(sol.x, sol.rootY, sol.y);
        rig.root.rotation.y = sol.heading;
        applyPose(rig, sol.pose);
        for (const b of bodySolids(rig.root))
          for (const p of props) {
            if (/^(hand|forearm)/.test(b.name) && touch.test(p.name)) continue;
            if (!b.parts.some((q) => aabbOf(q).intersectsBox(p.aabb))) continue;
            if (b.parts.some((q) => intersects(q, p.obb))) problems.add(`${b.name}/${p.name} at ${t.toFixed(2)}`);
          }
      }
      expect([...problems].slice(0, 10)).toEqual([]);
    });
});

describe("the bar: the guest sits on the stool from its seat and faces the counter or the table", () => {
  it("mounts from the stand onto the stool's seat and faces its counter or table the whole visit", () => {
    for (const s of [...TE.bar.stools.map((x) => x.item), ...WAITER.seats.map((x) => x.item)]) {
      const sp = spot(s);
      const m = move(s.startsWith("bar_stool") ? `${STREET_BAR.counter}beer` : `${STREET_BAR.high}beer`);
      const run = runFor(m, s);
      const start = run.actor.at(0.01);
      expect(Math.hypot(start.x - sp.stand.x, start.y - sp.stand.y), `${s}: starts at its stand`).toBeLessThan(0.05);
      for (const t of [SEAT_BAR.mount + 0.1, m.enter - 0.1, m.enter + 2]) {
        const f = run.actor.at(t);
        expect(Math.hypot(f.x - sp.pose.x, f.y - sp.pose.y), `${s}: on the seat at ${t}`).toBeLessThan(0.08);
        // At the counter the guest sits turned towards the camera by the house bar's swivel, as at home.
        const want = s.startsWith("bar_stool") ? toCam(sp.poseLook, BAR_MOVE.swivel) : sp.poseLook;
        expect(angleGap(f.heading, want), `${s}: faces the ${s.startsWith("bar_stool") ? "counter" : "table"} at ${t}`).toBeLessThan(0.05);
        expect(angleGap(f.heading, sp.poseLook), `${s}: never turned further from it than the swivel`).toBeLessThanOrEqual(BAR_MOVE.swivel + 1e-6);
      }
    }
  });
});

