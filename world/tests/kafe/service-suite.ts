import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { solve, type Frame } from "../../src/anim/frame";
import { move } from "../../src/anim/kits";
import { SERVE, departOf, railLength, walkSeconds } from "../../src/anim/kits/kafe/plan";
import { timesOf } from "../../src/anim/kits/kafe/times";
import { LOAD, abortFrame, clearFrame, clearSeconds, homeSeconds, railOf, serveFrame, type Order, type Rail } from "../../src/anim/kits/kafe/robot";
import { cupBase, guestHeading, platePoint } from "../../src/anim/kits/kafe/table";
import { spot } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { buildRobotRig } from "../../src/character/robot";
import { lookFor } from "../../src/character/outfit";
import { angleGap } from "../../src/items/place";
import { aabbOf, FACING_TOL, REACH_TOL, runFor, solidsOf, staticSolids, type Solid } from "../anim/harness";
import { intersects, obbFrom, partsOf } from "../obb";
import { isKitchen, type ServiceEntry, type ServiceRobot } from "../../src/station/kafe/service";
import { shrink } from "../models";
import { DRINKS, MEALS } from "./orders";
import { Motion } from "../../src/live/hitch";
import { knownHitch } from "../anim/hitches";

// The service gates, for any of Kafe sokak's table-served places (the café's and the restaurant's): `data` is the
// place's robots, guest tables and features (the pass), its longest rail, its move names and its partition height.
export type ServiceData = {
  name: string;
  service: ServiceEntry[];
  items: { id: string; item: string }[];
  features: { kind: string; box: [number, number, number, number] }[];
  table: string;
  reach: number;
  partition: number;
  mealMove: (m: { id: string }) => string;
  drinkMove: (b: { id: string }) => string;
};

export function serviceSuite(data: ServiceData): void {

  type Seat = { robot: string; table: string; rail: Rail };

  const SEATS: Seat[] = data.service
    .filter((r): r is ServiceRobot => !isKitchen(r))
    .flatMap((r) =>
      r.seats.map((s) => {
        const sp = spot(s.item);
        return { robot: r.id, table: s.item, rail: railOf(s.route, r.pass, platePoint(sp), cupBase(sp), guestHeading(sp), data.reach) };
      }),
    );

  const MEAL: Order = { kind: "meal", meal: MEALS.find((m) => m.utensil === "knife_fork")! };
  const HANDS: Order = { kind: "meal", meal: MEALS.find((m) => m.utensil === "hands")! };
  const MUG: Order = { kind: "drink", drink: DRINKS.find((b) => b.vessel === "mug")! };
  const GLASS: Order = { kind: "drink", drink: DRINKS.find((b) => b.vessel === "highball") ?? DRINKS[0] };
  const ORDERS = [MEAL, HANDS, MUG, GLASS];

  const RATE = 60;
  const STEP = { move: 2.4 / RATE, turn: 0.2 };

  function serveSpan(rail: Rail, o: Order): number {
    return timesOf(o, data.reach).arrive + SERVE.place + homeSeconds(rail.route, false) + 0.5;
  }

  const route = (rail: Rail) => rail.route.map((p) => [p.x, p.y] as [number, number]);

  function trail(f: (s: number) => Frame, span: number): { s: number; f: Frame }[] {
    const out: { s: number; f: Frame }[] = [];
    for (let k = 0; k <= Math.ceil(span * RATE); k++) out.push({ s: k / RATE, f: f(k / RATE) });
    return out;
  }

  function jumps(list: { s: number; f: Frame }[]): string[] {
    const out: string[] = [];
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1].f;
      const b = list[i].f;
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > STEP.move) out.push(`root moved ${d.toFixed(3)} m at ${list[i].s.toFixed(2)}`);
      if (angleGap(a.heading, b.heading) > STEP.turn) out.push(`turned ${angleGap(a.heading, b.heading).toFixed(2)} at ${list[i].s.toFixed(2)}`);
    }
    return out.slice(0, 4);
  }

  describe(`${data.name} service: the robots' rails and timeline`, () => {
    it("serves every table from exactly one robot", () => {
      const tables = data.items.filter((i) => i.item === data.table).map((i) => i.id);
      expect(SEATS.map((s) => s.table).sort()).toEqual([...tables].sort());
    });

    it("fits every rail into the fixed reach, so an order arrives at the same moment at every table and is never taken before it is on the pass", () => {
      for (const s of SEATS) {
        const L = railLength(route(s.rail));
        expect(walkSeconds(L), `${s.table} (${L.toFixed(2)} m)`).toBeLessThanOrEqual(data.reach);
        for (const o of ORDERS) {
          const T = timesOf(o, data.reach);
          expect(departOf(route(s.rail), T.arrive) - SERVE.load, `${s.table} ${o.kind}: taken off the pass before it is ready`).toBeGreaterThanOrEqual(T.ready - 1e-9);
        }
      }
    });

    it("brings the order to the serve spot at the arrival and faces the table while placing", () => {
      for (const s of SEATS)
        for (const o of ORDERS) {
          const arrive = timesOf(o, data.reach).arrive;
          const at = serveFrame(s.rail, o, arrive, 0).frame;
          expect(Math.hypot(at.x - s.rail.serve.x, at.y - s.rail.serve.y), s.table).toBeLessThan(1e-3);
          for (let u = 0; u <= SERVE.place; u += 0.1) {
            const f = serveFrame(s.rail, o, arrive + u, 0).frame;
            const want = Math.atan2(s.rail.plate[0] - f.x, s.rail.plate[2] - f.y);
            expect(angleGap(f.heading, want), `${s.table} at ${u.toFixed(1)}`).toBeLessThan(FACING_TOL);
          }
        }
    });

    it("moves continuously: serving, clearing and taking an order back after a cut", () => {
      const problems: string[] = [];
      for (const s of SEATS)
        for (const o of [MEAL, MUG]) {
          const arrive = timesOf(o, data.reach).arrive;
          problems.push(...jumps(trail((t) => serveFrame(s.rail, o, t, t).frame, serveSpan(s.rail, o))).map((p) => `${s.table} serve: ${p}`));
          problems.push(...jumps(trail((t) => clearFrame(s.rail, o, t, t).frame, clearSeconds(s.rail) + 0.5)).map((p) => `${s.table} clear: ${p}`));
          const depart = departOf(route(s.rail), arrive);
          for (const cut of [depart - SERVE.load * 0.5, depart + 0.3, (depart + arrive) / 2, arrive + SERVE.hand * 0.5]) {
            const before = serveFrame(s.rail, o, cut, cut).frame;
            const after = trail((t) => abortFrame(s.rail, o, cut, t, cut + t).frame, homeSeconds(s.rail.route, true) + 1);
            const first = after[0].f;
            if (Math.hypot(first.x - before.x, first.y - before.y) > STEP.move) problems.push(`${s.table} cut ${cut.toFixed(2)}: the robot jumps when the guest leaves`);
            problems.push(...jumps(after).map((p) => `${s.table} back after cut ${cut.toFixed(2)}: ${p}`));
          }
        }
      expect(problems.slice(0, 12)).toEqual([]);
    });

    // The screen's hitch detector (src/live/hitch.ts) over the same runs, root, pose and soles: every rail starts and
    // stops eased, takes its corners on the shared corner rule and brakes before it turns back after a cut.
    it("moves without a hitch: serving, clearing and taking an order back after a cut", () => {
      const problems: string[] = [];
      const hitches = (what: string, span: number, at: (t: number) => Frame) => {
        const m = new Motion();
        const seen = new Set<string>();
        for (let k = 0; k <= span * RATE; k++) {
          const t = k / RATE;
          const f = at(t);
          const sol = solve(f, null);
          for (const h of m.push(t, { x: sol.x, y: sol.y, heading: sol.heading, opacity: f.opacity, rootY: sol.rootY, skeleton: sol.skeleton, planted: !!f.planted }))
            if (!seen.has(h.kind) && !knownHitch(`${what}: hitch ${h.kind} ${h.part}`, what.split(" ")[0])) {
              seen.add(h.kind);
              problems.push(`${what}: hitch ${h.kind} ${h.part} ${h.value.toFixed(1)} over ${h.limit.toFixed(1)} at ${t.toFixed(2)}`);
            }
        }
      };
      for (const s of SEATS)
        for (const o of [MEAL, MUG]) {
          const arrive = timesOf(o, data.reach).arrive;
          hitches(`${s.table} serve`, serveSpan(s.rail, o), (t) => serveFrame(s.rail, o, t, t).frame);
          hitches(`${s.table} clear`, clearSeconds(s.rail) + 0.5, (t) => clearFrame(s.rail, o, t, t).frame);
          const depart = departOf(route(s.rail), arrive);
          for (const cut of [depart - SERVE.load * 0.5, depart + 0.3, (depart + arrive) / 2, arrive + SERVE.hand * 0.5])
            hitches(`${s.table} cut ${cut.toFixed(2)}`, cut + homeSeconds(s.rail.route, true) + 1, (t) => (t < cut ? serveFrame(s.rail, o, t, t).frame : abortFrame(s.rail, o, cut, t - cut, t).frame));
        }
      expect(problems.slice(0, 12)).toEqual([]);
    });

    it("holds the order in its hands while loading, carrying, placing and clearing", () => {
      const problems: string[] = [];
      for (const s of SEATS.filter((_, i) => i % 3 === 0))
        for (const o of ORDERS) {
          const arrive = timesOf(o, data.reach).arrive;
          const depart = departOf(route(s.rail), arrive);
          const spans: [string, (t: number) => Frame, number, number][] = [
            ["load", (t) => serveFrame(s.rail, o, t, t).frame, depart - SERVE.load * (1 - LOAD.over), depart],
            ["carry", (t) => serveFrame(s.rail, o, t, t).frame, depart, arrive],
            ["place", (t) => serveFrame(s.rail, o, t, t).frame, arrive, arrive + SERVE.hand],
            ["pick", (t) => clearFrame(s.rail, o, t, t).frame, railLength(s.rail.route.map((p) => [p.x, p.y])) / SERVE.speed + SERVE.clear.pick * 0.45, railLength(s.rail.route.map((p) => [p.x, p.y])) / SERVE.speed + SERVE.clear.pick],
          ];
          for (const [what, at, a, b] of spans)
            for (let t = a; t <= b; t += 1 / 30) {
              const f = at(t);
              const sol = solve(f, null);
              for (const side of ["L", "R"] as const) {
                const h = f.hands[side];
                if (!h || h.w < 0.999) continue;
                if ((sol.reach[side] ?? 0) > REACH_TOL) problems.push(`${s.table} ${o.kind} ${what}: hand ${side} misses by ${(sol.reach[side] ?? 0).toFixed(3)} at ${t.toFixed(2)}`);
              }
            }
        }
      expect(problems.slice(0, 12)).toEqual([]);
    });

    it("hands the order over at the table without a jump: the robot's last frame and the guest's first are the same", () => {
      for (const s of SEATS.filter((_, i) => i % 4 === 0))
        for (const o of ORDERS) {
          const id = o.kind === "meal" ? data.mealMove(o.meal) : data.drinkMove(o.drink);
          const T = timesOf(o, data.reach);
          const robot = serveFrame(s.rail, o, T.handed - 1e-4, 0).frame.held;
          const run = runFor(move(id), s.table);
          const guest = run.actor.at(T.handed + 1e-3).frame.held;
          const early = run.actor.at(T.set - 0.05).frame.held;
          expect(early.filter((h) => robot.some((r) => r.kind === h.kind)), `${id} ${s.table}: the order shows on the table before the robot sets it down`).toEqual([]);
          for (const t of [T.set + 0.05, T.handed - 0.05]) {
            const under = run.actor.at(t).frame.held;
            const over = serveFrame(s.rail, o, t, 0).frame.held;
            for (const r of over) {
              const g = under.find((x) => x.kind === r.kind);
              expect(g, `${id} ${s.table}: ${r.kind} has no guest copy under the robot's at ${t.toFixed(2)}`).toBeTruthy();
              const d = Math.hypot(g!.at![0] - r.at![0], g!.at![1] - r.at![1], g!.at![2] - r.at![2]);
              expect(d, `${id} ${s.table}: the guest's ${r.kind} is ${d.toFixed(4)} m from the robot's while it is set down`).toBeLessThan(2e-3);
            }
          }
          for (const r of robot) {
            const g = guest.find((x) => x.kind === r.kind);
            expect(g, `${id} ${s.table}: ${r.kind} is not on the table after the hand-over`).toBeTruthy();
            const d = Math.hypot(g!.at![0] - r.at![0], g!.at![1] - r.at![1], g!.at![2] - r.at![2]);
            expect(d, `${id} ${s.table}: ${r.kind} moves ${d.toFixed(4)} m at the hand-over`).toBeLessThan(2e-3);
          }
        }
    });

    it("orders the guest's served move around the robot: seated before it arrives, eating only after it lets go", () => {
      for (const o of ORDERS) {
        const T = timesOf(o, data.reach);
        expect(SERVE.sit).toBeLessThanOrEqual(T.prep);
        expect(T.ready).toBeLessThan(T.arrive);
        expect(T.handed).toBeLessThan(T.enter);
        expect(move(o.kind === "meal" ? data.mealMove(o.meal) : data.drinkMove(o.drink)).enter).toBe(T.enter);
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

  function hits(body: ReturnType<typeof bodySolids>, props: Solid[], t: number, skip: RegExp | null): string[] {
    const out: string[] = [];
    for (const b of body)
      for (const p of props) {
        if (skip?.test(p.name)) continue;
        if (!b.parts.some((o) => aabbOf(o).intersectsBox(p.aabb))) continue;
        if (b.parts.some((o) => intersects(o, p.obb))) out.push(`${b.name}/${p.name} at ${t.toFixed(2)}`);
      }
    return out;
  }

  // The kitchen pass ledges are drawn by the café scene, not as decor, so they are added here as solids.
  const LEDGES: Solid[] = data.features
    .filter((f) => f.kind === "pass")
    .map((f) => {
      const g = new THREE.BufferGeometry();
      g.boundingBox = new THREE.Box3(new THREE.Vector3(f.box[0], 0, f.box[1] - 0.12), new THREE.Vector3(f.box[2], data.partition + 0.06, f.box[3] + 0.12));
      const obb = shrink(obbFrom(g, new THREE.Matrix4()));
      return { name: "kafe.pass.ledge", obb, aabb: aabbOf(obb) };
    });

  describe(`${data.name} service: the robot never clips the furniture or the seated guest`, () => {
    const rig = buildRobotRig();
    const guestRig = buildRig(lookFor("male"));
    for (const s of SEATS)
      it(`${s.robot} to ${s.table}`, () => {
        // Only the walk and the work at both ends matter: the robot stands at its post until it takes the order.
        const from = departOf(route(s.rail), timesOf(MEAL, data.reach).arrive) - SERVE.load - 0.5;
        const xs = s.rail.route.map((p) => p.x);
        const ys = s.rail.route.map((p) => p.y);
        const props = [...staticSolids([Math.min(...xs) - 0.6, Math.min(...ys) - 0.6, Math.max(...xs) + 0.6, Math.max(...ys) + 0.6], new Set()), ...LEDGES];
        const guestRun = runFor(move(data.mealMove(MEAL.meal)), s.table, { body: "male" });
        const problems = new Set<string>();
        const span = serveSpan(s.rail, MEAL);
        const T = timesOf(MEAL, data.reach);
        for (let t = Math.max(0, from); t <= span; t += 1 / 15) {
          const f = serveFrame(s.rail, MEAL, t, t).frame;
          const sol = solve(f, null);
          rig.root.position.set(sol.x, sol.rootY, sol.y);
          rig.root.rotation.y = sol.heading;
          applyPose(rig, sol.pose);
          const body = bodySolids(rig.root);
          for (const h of hits(body, props, t, /^(floor|plate|meal|bev)/)) problems.add(h);
          if (t >= SERVE.sit) {
            const g = guestRun.actor.at(Math.min(t, T.enter + 6));
            guestRig.root.position.set(g.x, g.rootY, g.y);
            guestRig.root.rotation.y = g.heading;
            applyPose(guestRig, g.pose);
            guestRig.root.updateMatrixWorld(true);
            const guest = solidsOf(guestRig.root).map((x) => ({ ...x, name: `guest.${x.name}` }));
            for (const h of hits(body, guest, t, null)) problems.add(h);
          }
        }
        expect([...problems].slice(0, 10)).toEqual([]);
      });
  });
}
