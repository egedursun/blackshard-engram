import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { COOKING, dishOf, dishesOf } from "../src/cooking/menu";
import { move } from "../src/anim/moves";
import { copiesOf } from "../src/anim/spots";
import { stepTimeline } from "../src/anim/kits/cooking/moves";
import { stationOrigin, boardAt, BOARD_SCALE } from "../src/anim/kits/cooking/scene";
import { POURERS, TAKE, WASH, streamAt, takeShelf } from "../src/anim/kits/cooking/steps";
import { fryerState, takeDoors, tapOn, burnerOn, doorOpen } from "../src/anim/kits/cooking";
import { loadLateItems } from "../src/items/catalog";
import { buildProp } from "../src/fx/props";
import { heldMatrix } from "../src/fx/held";
import type { Frame, Held } from "../src/anim/frame";
import type { Solved } from "../src/anim/frame";
import { builtAll } from "./models";
import { house } from "../src/house";

beforeAll(async () => {
  await loadLateItems();
});

const HANGING = new Set(["cook.basket"]);

const STUDIO = new Set(["studio_fridge", "studio_pantry", "studio_sink", "studio_counter", "studio_stove", "fryer", "studio_oven", "studio_table"]);

function ctxOf(id: string, dish: string) {
  const spot = copiesOf("studio_stove")[0];
  return { move: id, copy: 0, spot, stops: [], origin: stationOrigin("studio_fridge"), robot: false, dish };
}

function frameAt(id: string, dish: string, t: number): Frame {
  return move(id).frame(ctxOf(id, dish) as never, "enter", t, { cycle: 0, cut: false, from: null, stopped: null });
}

function objectOf(f: Frame, h: Held): THREE.Object3D {
  const o = buildProp(h.kind);
  o.matrixAutoUpdate = false;
  o.matrix.copy(heldMatrix({ x: f.x, y: f.y, heading: f.heading } as unknown as Solved, h));
  o.updateMatrixWorld(true);
  return o;
}

function steps(method: string, dish: string) {
  return stepTimeline(method, dish);
}

const fx = (id: string, dish: string, t: number, phase: "enter" | "loop" | "exit" = "enter") => ({ move: id, phase, t, walk: null, dish, stopped: null, cut: false });

describe("the cooking studio's moving parts work when used and stay still otherwise", () => {
  for (const m of COOKING.methods)
    for (const dish of dishesOf(m.id)) {
      const src = dishOf(dish.id)!.source;
      it(`${m.move} / ${dish.id}: the ${src === "studio_pantry" ? "pantry" : "fridge"} doors swing open before the hand goes in and close after, and the produce comes out of the open interior`, () => {
        const take = steps(m.id, dish.id).find((s) => s.move === "take")!;
        const open = (t: number) => takeDoors(fx(m.move, dish.id, take.at + t));
        const which = src === "studio_pantry" ? "pantry" : "fridge";
        const other = which === "pantry" ? "fridge" : "pantry";
        expect(open(0)[which]).toBe(0);
        for (let t = TAKE.reach[0]; t < TAKE.close[0]; t += 0.1) {
          expect(open(t)[which], `open at ${t.toFixed(1)}`).toBeGreaterThan(0.95);
          expect(open(t)[other]).toBe(0);
        }
        expect(open(TAKE.close[1])[which]).toBeLessThan(0.01);
        expect(open(take.dur)[which], "closing as the engram turns away").toBeGreaterThan(0.5);
        const shelf = takeShelf(src);
        const b = house.items.find((i) => i.item === src)!.box;
        expect(shelf[0] > b[0] && shelf[0] < b[2] && shelf[2] > b[1] && shelf[2] < b[3], "the produce sits inside the cabinet").toBe(true);
        const f = frameAt(m.move, dish.id, take.at + 1.25);
        const hand = f.hands.R!;
        expect(Math.hypot(hand.p[0] - shelf[0], hand.p[1] - shelf[1], hand.p[2] - shelf[2])).toBeLessThan(0.08);
        expect(open(1.25)[which]).toBeGreaterThan(0.95);
      });
    }

  for (const m of COOKING.methods.filter((x) => x.sequence.some((s) => s.moves.includes("wash")))) {
    const dish = dishesOf(m.id)[0].id;
    it(`${m.move}: the tap runs and its water is visible while the produce is held under the stream, and is off before and after`, () => {
      const wash = steps(m.id, dish).find((s) => s.move === "wash")!;
      expect(tapOn(fx(m.move, dish, wash.at - 0.5))).toBe(0);
      expect(tapOn(fx(m.move, dish, wash.at + wash.dur + 0.5))).toBe(0);
      let under = 0;
      for (let t = 1.0; t < 2.6; t += 0.1) {
        expect(tapOn(fx(m.move, dish, wash.at + t)), `tap at ${t.toFixed(1)}`).toBeGreaterThan(0.99);
        const f = frameAt(m.move, dish, wash.at + t);
        const food = f.held.find((h) => h.kind === "cook.whole" && h.at && h.opacity > 0.5)!;
        const s = streamAt(food.at![1]);
        if (Math.hypot(food.at![0] - s[0], food.at![2] - s[2]) < 0.05) under++;
      }
      expect(under).toBeGreaterThan(12);
      const sink = builtAll().find((b) => b.p.kind === "studio_sink")!.root;
      const water = sink.getObjectByName("studio_sink.water")!;
      expect(water.visible).toBe(false);
      expect(water.children.length).toBeGreaterThan(5);
      expect(WASH.on[1]).toBeLessThan(1.0);
    });
  }

  it("keeps every door, tap, burner, fryer light and the basket still while the engram is not using them", () => {
    for (const m of COOKING.methods) {
      const dish = dishesOf(m.id)[0].id;
      for (const st of [fx(m.move, dish, 1.0, "loop"), fx("idle", dish, 0, "enter"), fx(m.move, dish, 2.0, "exit")]) {
        expect(takeDoors(st)).toEqual({ fridge: 0, pantry: 0 });
        expect(tapOn(st)).toBe(0);
        expect(burnerOn(st)).toBe(0);
        expect(doorOpen(st)).toBe(0);
        expect(fryerState(st)).toEqual({ heat: false, ready: false, bubbles: false, basketOut: false });
      }
    }
    const fryer = builtAll().find((b) => b.p.kind === "fryer")!.root;
    for (const name of ["fryer.bubbles", "glow.fryer.heat", "glow.fryer.ready"]) expect(fryer.getObjectByName(name)!.visible, name).toBe(false);
    expect(fryer.getObjectByName("fryer.basket")!.visible).toBe(true);
  });
});

describe("held props sit the right way round and food sits on what it rests on", () => {
  for (const m of COOKING.methods.filter((x) => ["pan", "pot", "prep"].includes(x.id))) {
    const dish = dishesOf(m.id)[0].id;
    it(`${m.move}: the bottle or jug pours from its spout, neck down, into the vessel`, () => {
      const step = steps(m.id, dish).find((s) => s.move === (m.id === "prep" ? "pour" : "vessel_on"))!;
      const peak = m.id === "prep" ? 1.6 : 2.95;
      const f = frameAt(m.move, dish, step.at + peak);
      // The jug at whatever level it has drained to (fx/props/beverages.ts drainKind).
      const h = f.held.find((x) => x.kind === "bar.bottle" || /^bev\.jug(\.d\d+)?$/.test(x.kind))!;
      expect(h, "a pourer is held").toBeDefined();
      const o = objectOf(f, h);
      const P = POURERS[h.kind];
      const tip = new THREE.Vector3(...P.tip).applyMatrix4(o.matrixWorld);
      const grip = new THREE.Vector3(...P.grip).applyMatrix4(o.matrixWorld);
      const neck = tip.clone().sub(grip).normalize();
      expect(neck.y, "the neck points down").toBeLessThan(-0.35);
      const target = ["cook.pan", "cook.pot", "cook.deep_bowl", "cook.board"].map((k) => f.held.find((x) => x.kind === k && x.at)).find(Boolean)!;
      const flat = Math.hypot(tip.x - target.at![0], tip.z - target.at![2]);
      expect(flat, "the spout is over the vessel").toBeLessThan(0.07);
      expect(tip.y).toBeGreaterThan(target.at![1]);
      const base = new THREE.Vector3(0, 0, 0).applyMatrix4(o.matrixWorld);
      expect(base.y, "the bottom is up, above the spout").toBeGreaterThan(tip.y);
    });
  }

  it("rolls the pin flat and across its own axis, back and forth over the dough", () => {
    const m = COOKING.methods.find((x) => x.id === "dough")!;
    const dish = dishesOf("dough")[0].id;
    const step = steps("dough", dish).find((s) => s.move === "roll_out")!;
    const at = (t: number) => {
      const f = frameAt(m.move, dish, step.at + t);
      const h = f.held.find((x) => x.kind === "cook.rolling_pin")!;
      const o = objectOf(f, h);
      return { axis: new THREE.Vector3(1, 0, 0).transformDirection(o.matrixWorld), pos: new THREE.Vector3().setFromMatrixPosition(o.matrixWorld) };
    };
    const a = at(1.5);
    const b = at(1.85);
    expect(Math.abs(a.axis.y)).toBeLessThan(0.05);
    const travel = b.pos.clone().sub(a.pos);
    expect(Math.abs(travel.y)).toBeLessThan(0.005);
    expect(Math.hypot(travel.x, travel.z)).toBeGreaterThan(0.01);
    expect(Math.abs(travel.clone().normalize().dot(a.axis))).toBeLessThan(0.15);
  });

  it("chops on the board: the produce and the pieces lie on the board's top, not above it", () => {
    for (const m of COOKING.methods.filter((x) => x.sequence.some((s) => s.moves.includes("chop")))) {
      const dish = dishesOf(m.id)[0].id;
      const step = steps(m.id, dish).find((s) => s.move === "chop")!;
      for (const k of [0.2, 0.5, 0.85]) {
        const f = frameAt(m.move, dish, step.at + step.dur * k);
        const boardHeld = f.held.find((x) => x.kind === "cook.board" && x.at)!;
        const top = new THREE.Box3().setFromObject(objectOf(f, boardHeld)).max.y;
        for (const h of f.held.filter((x) => (x.kind === "cook.bits" || x.kind === "cook.whole") && x.at && x.opacity > 0.3)) {
          const box = new THREE.Box3().setFromObject(objectOf(f, h));
          expect(Math.abs(box.min.y - top), `${m.id} ${h.kind} at ${k}: ${(box.min.y - top) * 1000} mm`).toBeLessThan(0.005);
        }
      }
    }
    expect(BOARD_SCALE).toBeGreaterThan(1);
    expect(boardAt("counter")[1]).toBeGreaterThan(0.9);
  });
});

describe("nothing in the studio floats or sinks at any step of any method", () => {
  let supports: THREE.Object3D[] = [];
  beforeAll(() => {
    const room = house.rooms.mutfak;
    supports = builtAll()
      .filter((b) => STUDIO.has(b.p.kind) || (b.p.box[0] >= room.x && b.p.box[2] <= room.x + room.w && b.p.box[1] >= room.y && b.p.box[3] <= room.y + room.h))
      .flatMap((b) => [b.root, ...b.extras]);
  });
  for (const m of COOKING.methods) {
    const dish = dishesOf(m.id)[0].id;
    it(`${m.move}: every resting prop and every bit of food touches what is under it`, () => {
      const problems: string[] = [];
      const ray = new THREE.Raycaster();
      for (const s of steps(m.id, dish)) {
        const t = s.at + s.dur * 0.5;
        const f = frameAt(m.move, dish, t);
        const g = frameAt(m.move, dish, t + 0.05);
        const objs = f.held.map((h) => (h.at && !h.hand ? objectOf(f, h) : null));
        f.held.forEach((h, i) => {
          if (!h.at || h.hand || h.opacity < 0.5 || (h.stretch ?? 1) > 1.5) return;
          const moved = !g.held.some((x) => x.kind === h.kind && x.at && Math.hypot(x.at[0] - h.at![0], x.at[1] - h.at![1], x.at[2] - h.at![2]) < 0.002);
          if (moved || HANGING.has(h.kind)) return;
          const inHand = (["L", "R"] as const).some((side) => {
            const p = f.hands[side];
            return p && p.w > 0.5 && Math.hypot(p.p[0] - h.at![0], p.p[1] - h.at![1], p.p[2] - h.at![2]) < 0.22;
          });
          if (inHand) return;
          const box = new THREE.Box3().setFromObject(objs[i]!);
          const c = box.getCenter(new THREE.Vector3());
          const from = new THREE.Vector3(c.x, box.min.y + 0.003, c.z);
          ray.set(from, new THREE.Vector3(0, -1, 0));
          ray.far = 0.2;
          const others = objs.filter((o, j) => o && j !== i) as THREE.Object3D[];
          const hits = ray.intersectObjects([...others, ...supports], true);
          const gap = hits.length ? hits[0].distance - 0.003 : Infinity;
          if (gap > 0.008) problems.push(`${s.step} ${h.kind} ${gap === Infinity ? "floats over nothing" : `${(gap * 1000).toFixed(0)} mm`}`);
        });
      }
      expect(problems).toEqual([]);
    });
  }
});
