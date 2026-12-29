import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { solve, type Frame, type Held } from "../../src/anim/frame";
import { baristaFrame, cookFrame, emptyKind, homeFrame, homeSecondsOf, kitchenMoments, KITCHEN_SOUNDS, longestCarry, longestMove, type Kitchen, type KitchenFrame, type Spot } from "../../src/anim/kits/kafe/kitchen";
import { SERVE } from "../../src/anim/kits/kafe/plan";
import { loadAt, passYaw, railOf, serveFrame, type Order, type Rail } from "../../src/anim/kits/kafe/robot";
import { PREP, prepKind, prepSeconds, timesOf, type PrepKind } from "../../src/anim/kits/kafe/times";
import { cupBase, guestHeading, platePoint } from "../../src/anim/kits/kafe/table";
import { spot } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildRobotRig } from "../../src/character/robot";
import { hasProp } from "../../src/fx/props/index";
import { BEVERAGES } from "../../src/items/beverages";
import { SERVED } from "../../src/items/meals";
import { isKitchen, type ServiceEntry, type ServiceRobot } from "../../src/station/kafe/service";
import { aabbOf, REACH_TOL, staticSolids, type Solid } from "../anim/harness";
import { intersects, obbFrom, partsOf } from "../obb";
import { shrink } from "../models";

// The kitchen gates, for any of Kafe sokak's kitchens (the café's and the restaurant's, which is the café's own layout
// moved to the restaurant's open kitchen): `data` is the place's robots and kitchen, its features (the pass), its
// longest rail and the height of its partition.
export type KitchenData = { name: string; service: ServiceEntry[]; features: { kind: string; box: [number, number, number, number] }[]; reach: number; partition: number };

export function kitchenSuite(data: KitchenData): void {
  const K: Kitchen = data.service.find(isKitchen)!.kitchen as Kitchen;
  const ROBOTS = data.service.filter((r): r is ServiceRobot => !isKitchen(r));

  // One table per service robot: every spot on the pass.
  const RAILS: { table: string; rail: Rail }[] = ROBOTS.map((r) => {
    const s = r.seats[r.seats.length - 1];
    const sp = spot(s.item);
    return { table: s.item, rail: railOf(s.route, r.pass, platePoint(sp), cupBase(sp), guestHeading(sp), data.reach) };
  });

  const spotOf = (rail: Rail): Spot => ({ at: rail.pass, yaw: passYaw(rail) });

  const ALL: Order[] = [...BEVERAGES.map((drink) => ({ kind: "drink" as const, drink })), ...SERVED.map((meal) => ({ kind: "meal" as const, meal }))];

  // One order of every kind of preparation and every vessel.
  const SAMPLE: Order[] = [...new Map(ALL.map((o) => [`${prepKind(o)}:${o.kind === "drink" ? o.drink.vessel : o.meal.family}`, o])).values()];

  const RATE = 30;

  function kitchenAt(o: Order, sp: Spot, s: number, t: number): KitchenFrame {
    return o.kind === "drink" ? baristaFrame(K, o, sp, s, t) : cookFrame(K, o, sp, s, t);
  }

  // The order's own props: its cup or glass at any fill, its empty vessel or its dish (not the tools or the food in
  // the pan).
  function mine(o: Order, held: Held[]): Held[] {
    const id = o.kind === "drink" ? o.drink.id : o.meal.id;
    return held.filter((h) => h.kind === `bev.${id}` || h.kind.startsWith(`bev.${id}.f`) || h.kind === emptyKind({ id }) || h.kind === `meal.${id}` || h.kind.startsWith(`meal.${id}.`));
  }

  // World yaw of a held prop drawn by a body facing `heading`.
  const yawOf = (h: Held, heading: number) => heading + (h.rot?.[1] ?? 0);

  const gap = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  describe(`${data.name} kitchen: every order is made in view, from things that are already there`, () => {
    it("registers every prop the kitchen draws, and the house sounds it plays", () => {
      for (const o of ALL) {
        expect(hasProp(o.kind === "drink" ? `bev.${o.drink.id}.f0` : emptyKind(o.meal)), o.kind === "drink" ? o.drink.id : o.meal.id).toBe(true);
        for (const m of kitchenMoments(o)) expect(KITCHEN_SOUNDS).toContain(m.sound);
      }
      for (const kind of ["bev.jar", "bev.teapot", "cook.pan", "cook.pot", "cook.bits", "cook.liquid"]) expect(hasProp(kind), kind).toBe(true);
    });

    it("takes the same time for the same order every time, and plays its sounds while it is being made", () => {
      for (const o of ALL) {
        const T = timesOf(o, data.reach);
        expect(timesOf(o, data.reach)).toEqual(T);
        expect(T.ready).toBeCloseTo(SERVE.sit + prepSeconds(prepKind(o)), 9);
        for (const m of kitchenMoments(o)) {
          expect(m.at).toBeGreaterThanOrEqual(SERVE.sit);
          expect(m.at).toBeLessThanOrEqual(T.ready);
        }
      }
    });

    it("fits every walk to the pass into the carry budget", () => {
      expect(longestCarry(K)).toBeLessThanOrEqual(PREP.carry);
      expect(longestMove(K)).toBeLessThanOrEqual(PREP.walk);
    });

    it("keeps every order on one continuous path: shelf, equipment, pass, service robot, table", () => {
      const problems: string[] = [];
      for (const o of ALL)
        for (const { table, rail } of RAILS) {
          const sp = spotOf(rail);
          const prep = prepSeconds(prepKind(o));
          let last: { at: number[]; yaw: number } | null = null;
          let first: number | null = null;
          for (let k = 0; k <= Math.ceil(prep * RATE); k++) {
            const s = Math.min(prep, k / RATE);
            const f = kitchenAt(o, sp, s, 0);
            const items = f.done ? f.onPass : mine(o, f.frame.held);
            const heading = f.done ? 0 : f.frame.heading;
            if (!items.length) {
              if (last) problems.push(`${table} ${o.kind}: the order vanishes at ${s.toFixed(2)}`);
              continue;
            }
            const lead = items[0];
            const at = lead.at!;
            const yaw = yawOf(lead, heading);
            if (!last) {
              first = s;
              const hand = o.kind === "drink" ? f.frame.hands.R : f.frame.hands.L;
              if (!hand || hand.w < 0.999) problems.push(`${table} ${o.kind}: the order shows before a hand holds it at ${s.toFixed(2)}`);
            } else {
              if (gap(at, last.at) > 2.4 / RATE) problems.push(`${table} ${o.kind} ${lead.kind}: jumps ${gap(at, last.at).toFixed(3)} m at ${s.toFixed(2)}`);
              if (Math.abs(Math.atan2(Math.sin(yaw - last.yaw), Math.cos(yaw - last.yaw))) > 0.25) problems.push(`${table} ${o.kind}: turns at ${s.toFixed(2)}`);
            }
            last = { at, yaw };
          }
          if (first === null) problems.push(`${table} ${o.kind}: never made`);
          // The order waits on the pass exactly where the service robot takes it from, turned the same way.
          const onPass = kitchenAt(o, sp, prep + 1, 0).onPass[0];
          const load = loadAt(rail, o);
          const taken = serveFrame(rail, o, load + 1e-3, 0).frame;
          const robotHeld = taken.held[0];
          if (!onPass || !robotHeld) problems.push(`${table} ${o.kind}: nothing on the pass`);
          else {
            if (gap(onPass.at!, robotHeld.at!) > 2e-3) problems.push(`${table} ${o.kind}: the service robot takes it ${gap(onPass.at!, robotHeld.at!).toFixed(3)} m from where it stands`);
            const d = yawOf(onPass, 0) - yawOf(robotHeld, taken.heading);
            if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > 1e-3) problems.push(`${table} ${o.kind}: turned on the pick-up`);
          }
          if (load < timesOf(o, data.reach).ready) problems.push(`${table} ${o.kind}: picked up before it is on the pass`);
        }
      expect(problems.slice(0, 12)).toEqual([]);
    });
  });

  describe(`${data.name} kitchen: the robots move continuously`, () => {
    it("never jumps or snaps round: root, heading and the hands on what they hold", () => {
      const problems: string[] = [];
      const rate = 60;
      for (const o of SAMPLE)
        for (const { table, rail } of RAILS) {
          const sp = spotOf(rail);
          const prep = prepSeconds(prepKind(o));
          const who = o.kind === "drink" ? "barista" : "chef";
          const span = prep + homeSecondsOf(K, who, sp.at[0]) + 0.5;
          let prev: Frame | null = null;
          for (let k = 0; k <= span * rate; k++) {
            const s = k / rate;
            const f = s <= prep ? kitchenAt(o, sp, s, s).frame : homeFrame(K, who, sp.at[0], s - prep, s).frame;
            if (prev) {
              const d = Math.hypot(f.x - prev.x, f.y - prev.y);
              if (d > 2.4 / rate) problems.push(`${table} ${prepKind(o)}: root moves ${d.toFixed(3)} m at ${s.toFixed(2)}`);
              const turn = Math.abs(Math.atan2(Math.sin(f.heading - prev.heading), Math.cos(f.heading - prev.heading)));
              if (turn > 0.2) problems.push(`${table} ${prepKind(o)}: turns ${turn.toFixed(2)} at ${s.toFixed(2)}`);
              for (const side of ["L", "R"] as const) {
                const a = prev.hands[side];
                const b = f.hands[side];
                if (a && b && a.w > 0.999 && b.w > 0.999 && gap(a.p, b.p) > 2.4 / rate) problems.push(`${table} ${prepKind(o)}: hand ${side} jumps ${gap(a.p, b.p).toFixed(3)} m at ${s.toFixed(2)}`);
                if ((a?.w ?? 0) > 0.5 !== (b?.w ?? 0) > 0.5 && Math.abs((a?.w ?? 0) - (b?.w ?? 0)) > 0.25) problems.push(`${table} ${prepKind(o)}: hand ${side} snaps on or off at ${s.toFixed(2)}`);
              }
            }
            prev = f;
          }
        }
      expect([...new Set(problems.map((p) => p.replace(/^\w+_table_\d+ /, "")))].slice(0, 12)).toEqual([]);
    });
  });

  describe(`${data.name} kitchen: hands on everything they move`, () => {
    it("reaches every cup, glass, plate, lever, button, jar, kettle, pan and pot it holds", () => {
      const problems: string[] = [];
      for (const o of SAMPLE)
        for (const { table, rail } of RAILS) {
          const sp = spotOf(rail);
          const prep = prepSeconds(prepKind(o));
          for (let s = 0; s <= prep; s += 1 / 20) {
            const f = kitchenAt(o, sp, s, s).frame;
            const sol = solve(f, null);
            for (const side of ["L", "R"] as const) {
              const h = f.hands[side];
              if (!h || h.w < 0.999) continue;
              if ((sol.reach[side] ?? 0) > REACH_TOL) problems.push(`${table} ${prepKind(o)} ${o.kind === "drink" ? o.drink.vessel : o.meal.family}: hand ${side} misses by ${(sol.reach[side] ?? 0).toFixed(3)} at ${s.toFixed(2)}`);
            }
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

  // The hand on a lever, a button or the cup it takes off the row touches it by design; nothing else may.
  const TOUCH = /^kafe\.(fountain\.lever|espresso\.button|blender\.button|shelf\.(glass|cup|plate|bowl))/;

  describe(`${data.name} kitchen: the barista and the cook never clip the kitchen`, () => {
    const rig = buildRobotRig();
    const area: [number, number, number, number] = [K.drinks[0] - 0.6, K.drinks[1] - 0.2, K.cook[2] + 1.2, K.pass.y + 0.3];
    // The partition and the pass ledge on it are drawn by the café scene, not as decor: the wall (with its stone cap)
    // along the whole kitchen, and the ledge overhanging it on both sides at the pass (scene.ts).
    const box = (name: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => {
      const g = new THREE.BufferGeometry();
      g.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
      const obb = shrink(obbFrom(g, new THREE.Matrix4()));
      return { name, obb, aabb: aabbOf(obb) };
    };
    const ledges: Solid[] = data.features
      .filter((f) => f.kind === "pass")
      .flatMap((f) => [
        box("kafe.partition", area[0], 0, f.box[1] - 0.03, area[2], data.partition + 0.04, f.box[3] + 0.03),
        box("kafe.pass.ledge", f.box[0], data.partition, f.box[1] - 0.12, f.box[2], data.partition + 0.06, f.box[3] + 0.12),
      ]);
    const props: Solid[] = [...staticSolids(area, new Set()), ...ledges];
    const kinds: PrepKind[] = ["machine", "fountain", "kettle", "blender", "pan", "pot"];
    for (const kind of kinds)
      it(kind, () => {
        const o = SAMPLE.find((x) => prepKind(x) === kind)!;
        const problems = new Set<string>();
        for (const { rail } of RAILS) {
          const sp = spotOf(rail);
          const prep = prepSeconds(kind);
          const who = o.kind === "drink" ? "barista" : "chef";
          const home = homeSecondsOf(K, who, sp.at[0]);
          for (let s = 0; s <= prep + home; s += 1 / 15) {
            const f: Frame = s <= prep ? kitchenAt(o, sp, s, s).frame : homeFrame(K, who, sp.at[0], s - prep, s).frame;
            const sol = solve(f, null);
            rig.root.position.set(sol.x, sol.rootY, sol.y);
            rig.root.rotation.y = sol.heading;
            applyPose(rig, sol.pose);
            for (const b of bodySolids(rig.root))
              for (const p of props) {
                if (/^hand|forearm/.test(b.name) && TOUCH.test(p.name)) continue;
                if (!b.parts.some((q) => aabbOf(q).intersectsBox(p.aabb))) continue;
                if (b.parts.some((q) => intersects(q, p.obb))) problems.add(`${b.name}/${p.name} at ${s.toFixed(2)}`);
              }
          }
        }
        expect([...problems].slice(0, 10)).toEqual([]);
      });
  });
}
