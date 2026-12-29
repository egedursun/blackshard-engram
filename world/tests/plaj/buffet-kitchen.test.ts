import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { solve, type Frame, type Held } from "../../src/anim/frame";
import { BEACH_ORDERS, GUEST, ROBOT, clearSeconds, orderId, prepSeconds, robotSteps, timesOf, type PlajOrder } from "../../src/anim/kits/plaj/buffet-plan";
import {
  BUFFET_SOUNDS,
  CABINET,
  clearFrame,
  clearMoments,
  counterSpot,
  homeFrame,
  homeSeconds,
  openness,
  orderHeld,
  returnSpot,
  robotFrame,
  robotMoments,
  stepDurations,
  traySlot,
  type Kiosk,
} from "../../src/anim/kits/plaj/buffet-robot";
import { BEACH_MEAL_IDS } from "../../src/anim/kits/plaj/buffet-plan";
import { applyPose } from "../../src/character/pose";
import { buildRobotRig } from "../../src/character/robot";
import { hasProp } from "../../src/fx/props/index";
import { station } from "../../src/station/layout";
import sfx from "../../assets/sfx.json";
import { aabbOf, REACH_TOL, staticSolids, type Solid } from "../anim/harness";
import { intersects, partsOf } from "../obb";
import { shrink } from "../models";
import { useStation } from "../station-setup";
import { equipmentSolids } from "./kiosk";

// The beach buffet's kiosk robot, as the café's kitchen is held (tests/kafe/kitchen-suite.ts): every order is made in
// view from things that are always there, set on the counter where the engram's move takes it on the shared clock,
// and the robot moves continuously, with its hands on what they hold, never through the kiosk.

useStation();

const k = (station as unknown as { service: { id: string; kiosk?: Kiosk }[] }).service.find((s) => s.id === "plaj_robot")!.kiosk!;

// One order of every kind of preparation and every vessel or pack.
const SAMPLE: PlajOrder[] = [
  ...new Map(
    BEACH_ORDERS.map((o) => [o.kind === "drink" ? `drink:${o.drink.prep === "blender" || o.drink.prep === "shaker" || o.drink.prep === "pearls" ? "blender" : "fountain"}:${o.drink.vessel}` : o.kind === "snack" ? `snack:${o.snack.pack}:${o.snack.eat}` : `${o.kind}:${o.meal.family}:${o.meal.utensil}`, o] as const),
  ).values(),
];

const RATE = 60;
const gap = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const yawOf = (h: Held, heading: number) => heading + (h.rot?.[1] ?? 0);

// The order's own props among what the robot holds (not the jar, the scoop or the tray).
function mine(o: PlajOrder, held: Held[]): Held[] {
  const id = orderId(o);
  return held.filter((h) => h.kind === `bev.${id}` || h.kind.startsWith(`bev.${id}.f`) || h.kind === `plaj.empty.${id}` || h.kind === `meal.${id}` || h.kind.startsWith(`meal.${id}.`) || h.kind === `snack.${id}`);
}

describe("beach buffet: every order is made in view, from things that are already there", () => {
  it("draws only registered props and plays only house sounds", () => {
    const ids = new Set((sfx as { sounds: { id: string }[] }).sounds.map((s) => s.id));
    for (const s of BUFFET_SOUNDS) expect(ids.has(s), s).toBe(true);
    for (const o of BEACH_ORDERS) {
      for (const h of orderHeld(o, [0, 1, 0], 0, 0)) expect(hasProp(h.kind), h.kind).toBe(true);
      for (const m of [...robotMoments(o), ...clearMoments(o)]) expect(BUFFET_SOUNDS, m.sound).toContain(m.sound);
    }
    for (const kind of ["plaj.tray", "plaj.tray.food", "bev.jar", "ice_cream_scoop", "ice_cream_scoop_full"]) expect(hasProp(kind), kind).toBe(true);
  });

  it("takes the same time for the same order every time, every walk inside its budget", () => {
    for (const o of BEACH_ORDERS) {
      const d = stepDurations(k, o);
      expect(d.filter((x) => x < -1e-9), orderId(o)).toEqual([]);
      expect(d.reduce((a, x) => a + x, 0)).toBeCloseTo(prepSeconds(o), 6);
      expect(robotSteps(o).reduce((a, x) => a + x.dur, 0)).toBeCloseTo(prepSeconds(o), 9);
      const T = timesOf(o);
      for (const m of robotMoments(o)) {
        expect(m.at).toBeGreaterThanOrEqual(0);
        expect(m.at).toBeLessThanOrEqual(prepSeconds(o));
      }
      expect(T.ready).toBeCloseTo(T.start + prepSeconds(o), 6);
    }
  });

  it("has a slot in the cold cabinet for every meal, and a tray only ever out of it while the robot holds it", () => {
    expect(BEACH_MEAL_IDS.length).toBeLessThanOrEqual((CABINET.shelves.west.length + CABINET.shelves.east.length) * CABINET.cols);
    const slots = BEACH_MEAL_IDS.map((id) => traySlot(k, id));
    for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) expect(gap(slots[i], slots[j])).toBeGreaterThan(0.15);
    const problems: string[] = [];
    for (const o of BEACH_ORDERS.filter((x) => x.kind === "meal")) {
      for (let s = 0; s <= prepSeconds(o); s += 1 / 20) {
        const r = robotFrame(k, o, s, 0);
        const tray = r.held.filter((h) => h.kind === "plaj.tray");
        if ((r.trayOut !== null) !== (tray.length === 1)) problems.push(`${orderId(o)}: tray out ${r.trayOut} with ${tray.length} held at ${s.toFixed(2)}`);
        if (tray.length && !(r.frame.hands.L?.w === 1 && r.frame.hands.R?.w === 1)) problems.push(`${orderId(o)}: the tray is out of its slot with no hands on it at ${s.toFixed(2)}`);
        const d = openness(o, s).doors;
        const open = Math.max(d.west, d.east);
        if (r.trayOut !== null && open < 0.999 && gap(tray[0].at!, traySlot(k, orderId(o))) > 0.05) problems.push(`${orderId(o)}: the tray passes a shut door at ${s.toFixed(2)}`);
      }
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it("keeps every order on one continuous path from the hand that takes it to the counter, where the engram takes it", () => {
    const problems: string[] = [];
    for (const o of BEACH_ORDERS) {
      const prep = prepSeconds(o);
      let last: { at: number[]; yaw: number } | null = null;
      for (let n = 0; n <= Math.ceil(prep * 30); n++) {
        const s = Math.min(prep, n / 30);
        const r = robotFrame(k, o, s, 0);
        const items = r.done ? r.onCounter : mine(o, r.held);
        const heading = r.done ? 0 : r.frame.heading;
        if (!items.length) {
          if (last) problems.push(`${orderId(o)}: vanishes at ${s.toFixed(2)}`);
          continue;
        }
        const lead = items[0];
        if (!last) {
          const hand = o.kind === "meal" || o.kind === "ice" ? r.frame.hands.L : r.frame.hands.R;
          if (!hand || hand.w < 0.999) problems.push(`${orderId(o)}: shows before a hand holds it at ${s.toFixed(2)}`);
        } else {
          if (gap(lead.at!, last.at) > 2.4 / 30) problems.push(`${orderId(o)}: jumps ${gap(lead.at!, last.at).toFixed(3)} at ${s.toFixed(2)}`);
          const d = yawOf(lead, heading) - last.yaw;
          if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > 0.25) problems.push(`${orderId(o)}: turns at ${s.toFixed(2)}`);
        }
        last = { at: lead.at!, yaw: yawOf(lead, heading) };
      }
      const on = robotFrame(k, o, prep + 1, 0).onCounter[0];
      if (!on || gap(on.at!, orderHeld(o, counterSpot(k), Math.PI, 0)[0].at!) > 1e-6) problems.push(`${orderId(o)}: not on the counter's middle`);
      const T = timesOf(o);
      if (T.grab - GUEST.grab < T.ready) problems.push(`${orderId(o)}: the engram reaches for it before it is on the counter`);
    }
    expect(problems.slice(0, 12)).toEqual([]);
  });
});

function frames(o: PlajOrder): { s: number; f: Frame }[] {
  const prep = prepSeconds(o);
  const out: { s: number; f: Frame }[] = [];
  const span = prep + homeSeconds(k) + 0.3;
  for (let n = 0; n <= span * RATE; n++) {
    const s = n / RATE;
    out.push({ s, f: s <= prep ? robotFrame(k, o, s, s).frame : homeFrame(k, s - prep, s) });
  }
  return out;
}

function clearFrames(o: PlajOrder): { s: number; f: Frame }[] {
  const out: { s: number; f: Frame }[] = [];
  for (const place of ["back", "set"] as const) for (let n = 0; n <= (clearSeconds() + 0.3) * RATE; n++) out.push({ s: n / RATE, f: clearFrame(k, o, 0.5, place, n / RATE, n / RATE).frame });
  return out;
}

describe("beach buffet: the drinks the robot makes stay upright", () => {
  it("never tips a glass with a drink in it, from the shelf to the counter (the liquid inside its vessel, as tests/anim/liquids.test.ts holds the engram's)", () => {
    const problems: string[] = [];
    for (const o of BEACH_ORDERS.filter((x) => x.kind === "drink"))
      for (let s = 0; s <= prepSeconds(o); s += 1 / 30) {
        const r = robotFrame(k, o, s, 0);
        for (const h of mine(o, r.held)) if (Math.abs(h.rot?.[0] ?? 0) > 1e-6 || Math.abs(h.rot?.[2] ?? 0) > 1e-6) problems.push(`${orderId(o)}: ${h.kind} tipped at ${s.toFixed(2)}`);
      }
    expect(problems.slice(0, 6)).toEqual([]);
  });
});

describe("beach buffet: the robot moves continuously", () => {
  it("never jumps or snaps round: root, heading and the hands on what they hold, making, going home and clearing", () => {
    const problems: string[] = [];
    for (const o of SAMPLE)
      for (const list of [frames(o), clearFrames(o)]) {
        let prev: Frame | null = null;
        let prevS = -1;
        for (const { s, f } of list) {
          if (prev && s > prevS) {
            const d = Math.hypot(f.x - prev.x, f.y - prev.y);
            if (d > 2.4 / RATE) problems.push(`${orderId(o)}: root moves ${d.toFixed(3)} at ${s.toFixed(2)}`);
            const turn = Math.abs(Math.atan2(Math.sin(f.heading - prev.heading), Math.cos(f.heading - prev.heading)));
            if (turn > 0.2) problems.push(`${orderId(o)}: turns ${turn.toFixed(2)} at ${s.toFixed(2)}`);
            for (const side of ["L", "R"] as const) {
              const a = prev.hands[side];
              const b = f.hands[side];
              if (a && b && a.w > 0.999 && b.w > 0.999 && gap(a.p, b.p) > 2.4 / RATE) problems.push(`${orderId(o)}: hand ${side} jumps ${gap(a.p, b.p).toFixed(3)} at ${s.toFixed(2)}`);
              if ((a?.w ?? 0) > 0.5 !== (b?.w ?? 0) > 0.5 && Math.abs((a?.w ?? 0) - (b?.w ?? 0)) > 0.25) problems.push(`${orderId(o)}: hand ${side} snaps on or off at ${s.toFixed(2)}`);
            }
          }
          prev = f;
          prevS = s;
        }
      }
    expect([...new Set(problems)].slice(0, 12)).toEqual([]);
  });

  it("stays behind its counter: never past the back fitting, the counter or the corridor's ends", () => {
    const problems: string[] = [];
    const x0 = k.back[0] + 0.2;
    const x1 = k.end[2] - 0.2;
    for (const o of SAMPLE)
      for (const { s, f } of [...frames(o), ...clearFrames(o)]) if (f.x < x0 || f.x > x1 || f.y < k.back[3] || f.y > k.counter[1]) problems.push(`${orderId(o)}: at ${f.x.toFixed(2)},${f.y.toFixed(2)} at ${s.toFixed(2)}`);
    expect(problems.slice(0, 6)).toEqual([]);
  });
});

describe("beach buffet: hands on everything they move", () => {
  it("reaches every glass, lever, jar, plate, bowl, tray, scoop, utensil, door bar and pack it holds", () => {
    const problems: string[] = [];
    for (const o of SAMPLE)
      for (const { s, f } of [...frames(o).filter((_, i) => i % 3 === 0), ...clearFrames(o).filter((_, i) => i % 3 === 0)]) {
        const sol = solve(f, null);
        for (const side of ["L", "R"] as const) {
          const h = f.hands[side];
          if (!h || h.w < 0.999) continue;
          if ((sol.reach[side] ?? 0) > REACH_TOL) problems.push(`${orderId(o)}: hand ${side} misses by ${(sol.reach[side] ?? 0).toFixed(3)} at ${s.toFixed(2)}`);
        }
      }
    expect(problems.slice(0, 12)).toEqual([]);
  });

  it("sets the empties down on the counter's west end and takes them from there", () => {
    const o = BEACH_ORDERS[0];
    const at = clearFrame(k, o, 1, "back", 0, 0).onCounter[0].at!;
    expect(gap(at, orderHeld(o, returnSpot(k), Math.PI, 0)[0].at!)).toBeLessThan(1e-6);
    expect(clearFrame(k, o, 1, "back", clearSeconds(), 0).held.filter((h) => h.kind.startsWith("meal.")).length).toBe(0);
    expect(ROBOT.clear.out + ROBOT.clear.take + ROBOT.clear.back + ROBOT.clear.drop + ROBOT.clear.home).toBeCloseTo(clearSeconds(), 9);
  });
});

// The hand on a lever, a button, the glass, plate, bowl or pack it takes, the door bar, the lid and the scoop's cup
// touches by design; nothing else may.
const TOUCH = /^plaj\.buffet\.(kit\.(glass|lever|blender|plate|bowl|board|cutlery|cup|tub|hood|bin|cabinet\.shelf|cabinet\.stock)|door)/;

describe("beach buffet: the robot never clips the kiosk", () => {
  const rig = buildRobotRig();
  const area: [number, number, number, number] = [k.back[0] - 0.4, k.back[1] - 0.2, k.end[2] + 0.4, k.counter[3] + 0.2];
  const solids: Solid[] = [...staticSolids(area, new Set()), ...equipmentSolids(k)];
  const bodyParts = (root: THREE.Object3D) => {
    root.updateMatrixWorld(true);
    const out: { name: string; parts: ReturnType<typeof partsOf> }[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) out.push({ name: m.parent?.name ?? "robot", parts: partsOf(m).map((p) => shrink(p, 0.008)) });
    });
    return out;
  };
  for (const o of SAMPLE)
    it(`${o.kind} ${orderId(o)}`, () => {
      const problems = new Set<string>();
      for (const { s, f } of [...frames(o).filter((_, i) => i % 4 === 0), ...clearFrames(o).filter((_, i) => i % 4 === 0)]) {
        const sol = solve(f, null);
        rig.root.position.set(sol.x, sol.rootY, sol.y);
        rig.root.rotation.y = sol.heading;
        applyPose(rig, sol.pose);
        for (const b of bodyParts(rig.root))
          for (const p of solids) {
            if (/^hand|forearm/.test(b.name) && TOUCH.test(p.name)) continue;
            if (!b.parts.some((q) => aabbOf(q).intersectsBox(p.aabb))) continue;
            if (b.parts.some((q) => intersects(q, p.obb))) problems.add(`${b.name}/${p.name} at ${s.toFixed(2)}`);
          }
      }
      expect([...problems].slice(0, 10)).toEqual([]);
    });
});
