import * as THREE from "three";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { solve, type Frame, type Held } from "../../src/anim/frame";
import { copiesOf } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildRobotRig } from "../../src/character/robot";
import { hasProp } from "../../src/fx/props/index";
import "../../src/fx/props/park";
import { addThermosCups } from "../../src/fx/props/park";
import { SERVED } from "../../src/items/meals";
import { PARK_DIMS } from "../../src/station/park/dims";
import { cookingOf } from "../../src/anim/kits/kafe/times";
import { ROBOT_STEPS, THERMOS_BEVERAGES, backSeconds, fillerOf, hasCutlery, prepSeconds, robotSteps, stepStart, timesOf, type BuffetOrder } from "../../src/anim/kits/park/buffet-plan";
import { counterSpot, counterYaw, kioskOf, rackBasket, rackThermos, stockYaw } from "../../src/anim/kits/park/buffet-kiosk";
import { homeFrame, onCounter, prepFrame, prepTotal, returnFrame, returnPlaced } from "../../src/anim/kits/park/buffet-robot";
import { buffetAt, stockHeld, takenAt, type BuffetJob } from "../../src/anim/kits/park/buffet-service";
import { buffetSounds, engramMoments, robotMoments } from "../../src/anim/kits/park/buffet-sound";
import { aabbOf, REACH_TOL, solidsOf, type Solid } from "../anim/harness";
import { placed } from "../../src/items/catalog";
import { stationPlacements } from "../../src/station/registry";
import { intersects, partsOf } from "../obb";
import { shrink } from "../models";
import { Motion } from "../../src/live/hitch";
import { knownHitch } from "../anim/hitches";

// The park buffet's robot (anim/kits/park/buffet-robot.ts, buffet-service.ts), held to the café kitchen's rules
// (tests/kafe/kitchen.test.ts): every order is made in view from things that are already in the kiosk, the order
// and every stock copy move on one continuous path from the rack to the counter and back, the robot never jumps,
// its hands reach what they hold, and it never clips the kiosk.

addThermosCups(THERMOS_BEVERAGES);

const KS = copiesOf("park_kiosk")[0];
const k = kioskOf(KS);
const KD = PARK_DIMS.kiosk;

const ALL: BuffetOrder[] = [...SERVED.map((meal) => ({ kind: "picnic" as const, meal })), ...THERMOS_BEVERAGES.map((drink) => ({ kind: "thermos" as const, drink }))];

// One order per way the robot works: pan or pot, with or without cutlery; the machine and the kettle.
const SAMPLE: BuffetOrder[] = [
  ...new Map(SERVED.map((meal) => [`${cookingOf(meal)}:${hasCutlery(meal)}`, { kind: "picnic" as const, meal }])).values(),
  ...new Map(THERMOS_BEVERAGES.map((drink) => [fillerOf(drink), { kind: "thermos" as const, drink }])).values(),
];

const name = (o: BuffetOrder) => (o.kind === "picnic" ? o.meal.id : o.drink.id);
const slotsOf = (o: BuffetOrder) => (o.kind === "picnic" ? KD.baskets.length : KD.thermoses.length);
const gap = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));

// The order's own leading prop: the basket's body or the thermos (closed or open).
function lead(list: Held[]): Held | undefined {
  return list.find((h) => h.kind === "park.basket.body" || h.kind === "park.thermos" || h.kind === "park.thermos.open");
}

describe("park buffet: every order is made in view, from what is in the kiosk", () => {
  it("draws only registered props and plays only house sounds", () => {
    const sfx = JSON.parse(readFileSync(join(__dirname, "..", "..", "assets", "sfx.json"), "utf8")) as { sounds: { id: string }[] };
    const ids = new Set(sfx.sounds.map((s) => s.id));
    for (const s of buffetSounds()) expect(ids.has(s), s).toBe(true);
    for (const o of SAMPLE) {
      for (let s = 0; s <= prepTotal(o); s += 0.25) for (const h of [...prepFrame(k, o, 0, s, s).item, ...prepFrame(k, o, 0, s, s).tools]) expect(hasProp(h.kind), h.kind).toBe(true);
      for (const m of robotMoments(o, timesOf(o))) expect(ids.has(m.sound), m.sound).toBe(true);
    }
  });

  it("takes the same time for the same order every time, sets it on the counter before the engram takes it, and sounds only while it works", () => {
    for (const o of ALL) {
      const T = timesOf(o);
      expect(timesOf(o)).toEqual(T);
      expect(T.ready).toBeCloseTo(T.order + prepSeconds(o), 9);
      expect(prepTotal(o)).toBeCloseTo(prepSeconds(o), 9);
      expect(T.grab).toBeGreaterThan(T.ready);
      for (const m of robotMoments(o, T)) {
        expect(m.at, name(o)).toBeGreaterThanOrEqual(T.order);
        expect(m.at, name(o)).toBeLessThanOrEqual(T.ready);
      }
      const E = engramMoments(o, T, T.walk);
      for (const m of E.enter) expect(m.at).toBeLessThanOrEqual(T.enter);
      for (const m of E.exit) expect(m.at).toBeLessThanOrEqual(T.exit);
    }
  });

  it("keeps the order on one continuous path from the rack to the counter, the stock copy giving way to it at the frame the hands close on it", () => {
    const problems: string[] = [];
    const rate = 30;
    for (const o of ALL)
      for (let slot = 0; slot < slotsOf(o); slot++) {
        const total = prepTotal(o);
        const taken = takenAt({ order: o, T: timesOf(o) }) - timesOf(o).order;
        let last: { at: number[]; yaw: number } | null = null;
        for (let i = 0; i <= Math.ceil(total * rate); i++) {
          const s = Math.min(total, i / rate);
          const f = prepFrame(k, o, slot, s, s);
          const h = lead(f.item);
          if (s < taken - 1e-6) {
            if (h) problems.push(`${name(o)} ${slot}: shows before it is taken at ${s.toFixed(2)}`);
            continue;
          }
          if (!h) {
            problems.push(`${name(o)} ${slot}: vanishes at ${s.toFixed(2)}`);
            continue;
          }
          const yaw = h.rot![1];
          if (!last) {
            // The first frame it is the robot's: exactly where the stock copy stood.
            const stock = o.kind === "picnic" ? rackBasket(k, slot) : rackThermos(k, slot);
            if (gap(h.at!, stock) > 2e-3) problems.push(`${name(o)} ${slot}: taken ${gap(h.at!, stock).toFixed(3)} m from its rack place`);
            if (turn(yaw, stockYaw(k)) > 1e-3) problems.push(`${name(o)} ${slot}: turned on the rack`);
          } else {
            if (gap(h.at!, last.at) > 2.4 / rate) problems.push(`${name(o)} ${slot}: jumps ${gap(h.at!, last.at).toFixed(3)} m at ${s.toFixed(2)}`);
            if (turn(yaw, last.yaw) > 0.25) problems.push(`${name(o)} ${slot}: turns at ${s.toFixed(2)}`);
          }
          last = { at: h.at!, yaw };
        }
        // It ends standing on the counter exactly where the engram takes it from, turned the same way.
        const end = lead(prepFrame(k, o, slot, total, total).item)!;
        const counter = lead(onCounter(k, o))!;
        if (gap(end.at!, counter.at!) > 2e-3 || turn(end.rot![1], counter.rot![1]) > 1e-3) problems.push(`${name(o)} ${slot}: set down ${gap(end.at!, counter.at!).toFixed(3)} m from the hand-over place`);
        if (gap(counter.at!, counterSpot(k)) > 1e-6 || turn(counter.rot![1], counterYaw(k)) > 1e-6) problems.push(`${name(o)}: the hand-over place is not the counter's`);
      }
    expect(problems.slice(0, 12)).toEqual([]);
  });

  it("takes a returned basket or thermos from the counter back to its rack place", () => {
    const problems: string[] = [];
    for (const kind of ["picnic", "thermos"] as const)
      for (let slot = 0; slot < (kind === "picnic" ? KD.baskets.length : KD.thermoses.length); slot++) {
        let last: number[] | null = null;
        const placed = returnPlaced();
        for (let s = 0; s <= backSeconds(); s += 1 / 30) {
          const f = returnFrame(k, kind, slot, counterYaw(k), s, s);
          const h = lead(f.item);
          if (s < placed - 1e-6 && !h) problems.push(`${kind} ${slot}: vanishes at ${s.toFixed(2)}`);
          if (!h) continue;
          if (!last && gap(h.at!, counterSpot(k)) > 2e-3) problems.push(`${kind} ${slot}: taken ${gap(h.at!, counterSpot(k)).toFixed(3)} m from where the engram set it`);
          if (last && gap(h.at!, last) > 2.4 / 30) problems.push(`${kind} ${slot}: jumps at ${s.toFixed(2)}`);
          last = h.at!;
        }
        const rack = kind === "picnic" ? rackBasket(k, slot) : rackThermos(k, slot);
        const atPut = lead(returnFrame(k, kind, slot, counterYaw(k), placed - 1e-4, 0).item)!;
        if (gap(atPut.at!, rack) > 2e-3) problems.push(`${kind} ${slot}: put back ${gap(atPut.at!, rack).toFixed(3)} m from its rack place`);
      }
    expect(problems).toEqual([]);
  });

  it("shows each stock copy on its rack until the robot takes it and again from the frame it is put back", () => {
    for (const o of SAMPLE) {
      const T = timesOf(o);
      const job: BuffetJob = { key: "j", item: "x", order: o, origin: 100, slot: 0, T, own: T.walk, cut: null, returned: null, back: null, done: false, state: null, seen: 0, where: { kiosk: { x: 0, y: 0 }, place: { x: 0, y: 0 } } };
      const stockOf = (at: ReturnType<typeof buffetAt>) => (o.kind === "picnic" ? at.stock.baskets[0] : at.stock.thermoses[0]);
      expect(stockOf(buffetAt(k, [job], 100 + takenAt(job) - 1e-3))).toBe(true);
      expect(stockOf(buffetAt(k, [job], 100 + takenAt(job) + 1e-3))).toBe(false);
      // The counter shows the order from the moment it is set there until the engram's hand closes on it.
      expect(buffetAt(k, [job], 100 + T.ready - 0.05).counter.length).toBe(0);
      expect(buffetAt(k, [job], 100 + T.ready + 0.01).counter.length).toBeGreaterThan(0);
      expect(buffetAt(k, [job], 100 + T.grab - 1e-3).counter.length).toBeGreaterThan(0);
      expect(buffetAt(k, [job], 100 + T.grab + 1e-3).counter.length).toBe(0);
      // Set back by the engram: on the counter until the robot takes it, back on the rack from the frame it is put.
      job.returned = 100 + T.enter + 30 + T.handed;
      const r = job.returned;
      const back = buffetAt(k, [job], r + 0.01);
      expect(back.props.some((h) => (h.kind === "park.basket.body" || h.kind === "park.thermos") && gap(h.at!, counterSpot(k)) < 1e-3)).toBe(true);
      expect(job.back).toBe(r + 0.01);
      expect(stockOf(buffetAt(k, [job], r + returnPlaced() - 1e-3))).toBe(false);
      expect(stockOf(buffetAt(k, [job], r + 0.01 + returnPlaced() + 1e-3))).toBe(true);
      expect(stockHeld(k, [1, 1], [1, 1, 1]).length).toBeGreaterThan(0);
    }
  });
});

describe("park buffet: the robot moves continuously and reaches what it holds", () => {
  it("never jumps or snaps round: root, heading and the hands on what they hold", () => {
    const problems: string[] = [];
    const rate = 60;
    for (const o of SAMPLE)
      for (let slot = 0; slot < slotsOf(o); slot++) {
        const total = prepTotal(o);
        let prev: Frame | null = null;
        const span = total + ROBOT_STEPS.home + backSeconds();
        for (let i = 0; i <= span * rate; i++) {
          const s = i / rate;
          const f = s <= total ? prepFrame(k, o, slot, s, s).frame : s <= total + ROBOT_STEPS.home ? homeFrame(k, s - total, s).frame : returnFrame(k, o.kind, slot, counterYaw(k), s - total - ROBOT_STEPS.home, s).frame;
          if (prev) {
            const d = Math.hypot(f.x - prev.x, f.y - prev.y);
            if (d > 2.4 / rate) problems.push(`${name(o)} ${slot}: root moves ${d.toFixed(3)} m at ${s.toFixed(2)}`);
            if (turn(prev.heading, f.heading) > 0.2) problems.push(`${name(o)} ${slot}: turns ${turn(prev.heading, f.heading).toFixed(2)} at ${s.toFixed(2)}`);
            for (const side of ["L", "R"] as const) {
              const a = prev.hands[side];
              const b = f.hands[side];
              if (a && b && a.w > 0.999 && b.w > 0.999 && gap(a.p, b.p) > 2.4 / rate) problems.push(`${name(o)} ${slot}: hand ${side} jumps ${gap(a.p, b.p).toFixed(3)} m at ${s.toFixed(2)}`);
              if ((a?.w ?? 0) > 0.5 !== (b?.w ?? 0) > 0.5 && Math.abs((a?.w ?? 0) - (b?.w ?? 0)) > 0.25) problems.push(`${name(o)} ${slot}: hand ${side} snaps on or off at ${s.toFixed(2)}`);
            }
          }
          prev = f;
        }
      }
    expect([...new Set(problems)].slice(0, 12)).toEqual([]);
  });

  // The screen's hitch detector (src/live/hitch.ts) over the same runs, root, pose and soles.
  it("moves without a hitch: no start or stop at full speed, no sharp turn, no popping pose or sliding foot", () => {
    const problems: string[] = [];
    for (const o of SAMPLE)
      for (let slot = 0; slot < slotsOf(o); slot++) {
        const total = prepTotal(o);
        const span = total + ROBOT_STEPS.home + backSeconds();
        const m = new Motion();
        const seen = new Set<string>();
        for (let i = 0; i <= span * 60; i++) {
          const s = i / 60;
          const f = s <= total ? prepFrame(k, o, slot, s, s).frame : s <= total + ROBOT_STEPS.home ? homeFrame(k, s - total, s).frame : returnFrame(k, o.kind, slot, counterYaw(k), s - total - ROBOT_STEPS.home, s).frame;
          const sol = solve(f, null);
          for (const h of m.push(s, { x: sol.x, y: sol.y, heading: sol.heading, rootY: sol.rootY, skeleton: sol.skeleton, planted: !!f.planted })) {
            const key = `${name(o)} ${slot}: hitch ${h.kind} ${h.part}`;
            if (seen.has(key) || knownHitch(key, name(o))) continue;
            seen.add(key);
            problems.push(`${key} ${h.value.toFixed(1)} over ${h.limit.toFixed(1)} at ${s.toFixed(2)}`);
          }
        }
      }
    expect(problems.slice(0, 12)).toEqual([]);
  });

  it("reaches every basket, thermos, cup, dish, handle, lid, button and kettle it holds", () => {
    const problems: string[] = [];
    for (const o of SAMPLE) {
      for (let s = 0; s <= prepTotal(o); s += 1 / 20) {
        const f = prepFrame(k, o, 0, s, s).frame;
        const sol = solve(f, null);
        for (const side of ["L", "R"] as const) {
          const h = f.hands[side];
          if (!h || h.w < 0.999) continue;
          if ((sol.reach[side] ?? 0) > REACH_TOL) problems.push(`${name(o)}: hand ${side} misses by ${(sol.reach[side] ?? 0).toFixed(3)} at ${s.toFixed(2)} (${robotSteps(o).find((x, i, a) => s - stepStart(o, x.id) >= 0 && (i === a.length - 1 || s < stepStart(o, a[i + 1].id)))?.id})`);
        }
      }
    }
    expect(problems.slice(0, 12)).toEqual([]);
  });

  it("stays inside the kiosk, between the prep line and the counter", () => {
    const local = (x: number, y: number) => {
      // Back into the kiosk's model space.
      const o = k.at(0, 0, 0);
      const ex = k.at(1, 0, 0);
      const ez = k.at(0, 0, 1);
      const dx = x - o[0];
      const dz = y - o[2];
      return { x: dx * (ex[0] - o[0]) + dz * (ex[2] - o[2]), z: dx * (ez[0] - o[0]) + dz * (ez[2] - o[2]) };
    };
    for (const o of SAMPLE)
      for (let s = 0; s <= prepTotal(o) + ROBOT_STEPS.home; s += 1 / 10) {
        const f = s <= prepTotal(o) ? prepFrame(k, o, 1, s, s).frame : homeFrame(k, s - prepTotal(o), s).frame;
        const p = local(f.x, f.y);
        expect(Math.abs(p.x), `${name(o)} at ${s.toFixed(1)}`).toBeLessThanOrEqual(KD.prepX - 0.2);
        expect(p.z, `${name(o)} at ${s.toFixed(1)}`).toBeGreaterThanOrEqual(KD.robotZ - 1e-3);
        expect(p.z, `${name(o)} at ${s.toFixed(1)}`).toBeLessThanOrEqual(KD.serveZ + 1e-3);
      }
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

// A hand on the coffee machine's button, or setting something down on a surface, touches it by design; nothing
// else may.
const TOUCH = /^(glow\.)?kiosk\.(coffee\.(button|front)|prep\.top|counter\.top|rack|hob|dishes|bowls|cutlery|kettle)/;

describe("park buffet: the robot never clips the kiosk", () => {
  const rig = buildRobotRig();
  // The kiosk as built (station items are not among the house's static pieces).
  const props: Solid[] = solidsOf(placed(stationPlacements().find((p) => p.id === KS.id)!));
  it("finds the kiosk's parts", () => {
    expect(props.some((p) => p.name.startsWith("kiosk."))).toBe(true);
  });
  for (const o of SAMPLE)
    it(`${o.kind} ${name(o)}`, () => {
      const problems = new Set<string>();
      for (let slot = 0; slot < slotsOf(o); slot++) {
        const total = prepTotal(o);
        for (let s = 0; s <= total + ROBOT_STEPS.home + backSeconds(); s += 1 / 15) {
          const f: Frame = s <= total ? prepFrame(k, o, slot, s, s).frame : s <= total + ROBOT_STEPS.home ? homeFrame(k, s - total, s).frame : returnFrame(k, o.kind, slot, counterYaw(k), s - total - ROBOT_STEPS.home, s).frame;
          const sol = solve(f, null);
          rig.root.position.set(sol.x, sol.rootY, sol.y);
          rig.root.rotation.y = sol.heading;
          applyPose(rig, sol.pose);
          for (const bs of bodySolids(rig.root))
            for (const p of props) {
              if (/^hand|forearm/.test(bs.name) && TOUCH.test(p.name)) continue;
              if (!bs.parts.some((q) => aabbOf(q).intersectsBox(p.aabb))) continue;
              if (bs.parts.some((q) => intersects(q, p.obb))) problems.add(`${bs.name}/${p.name} at ${s.toFixed(2)}`);
            }
        }
      }
      expect([...problems].slice(0, 10)).toEqual([]);
    });
});
