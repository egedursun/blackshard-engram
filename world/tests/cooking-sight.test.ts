import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { COOKING, dishesOf } from "../src/cooking/menu";
import { move } from "../src/anim/moves";
import { copiesOf } from "../src/anim/spots";
import { stepTimeline } from "../src/anim/kits/cooking/moves";
import { loadLateItems } from "../src/items/catalog";
import { ISO } from "../src/scene/camera";
import { blockerOf } from "./sightline";
import { house } from "../src/house";
import { OVEN } from "../src/items/mutfak/dims";
import { fryerState } from "../src/anim/kits/cooking";

beforeAll(async () => {
  await loadLateItems();
});

const FOOD = /^(cook\.|meal\.|gh_produce\.)/;

function inOven(p: [number, number, number]): boolean {
  const o = house.items.find((i) => i.item === "studio_oven")!;
  return p[0] > o.box[0] - 0.3 && p[0] < o.box[2] + 0.05 && p[2] > o.box[1] - 0.05 && p[2] < o.box[3] + 0.3 && p[1] > OVEN.cavity.y - 0.1 && p[1] < OVEN.cavity.y + OVEN.cavity.h + 0.1;
}

function stowed(id: string, dish: string, t: number): (mesh: string) => boolean {
  const out = fryerState({ move: id, phase: "enter", t, walk: null, dish, stopped: null, cut: false }).basketOut;
  return (mesh) => out && mesh.startsWith("fryer.basket");
}

function inCabinet(p: [number, number, number], source: string): boolean {
  const c = house.items.find((i) => i.item === source)!;
  return p[0] > c.box[0] - 0.12 && p[0] < c.box[2] + 0.12 && p[2] > c.box[1] - 0.12 && p[2] < c.box[3] + 0.12;
}

describe("the cook at work in the cooking studio", () => {
  it("keeps both working hands and the food in plain view of the camera at every step of every method, but for the tray behind the oven glass and the produce coming out of an open fridge or pantry, the default view and the follow view alike", () => {
    expect(ISO.y).toBeGreaterThan(0);
    const spot = copiesOf("studio_stove")[0];
    const hidden: string[] = [];
    for (const m of COOKING.methods)
      for (const dish of [dishesOf(m.id)[0], dishesOf(m.id)[dishesOf(m.id).length - 1]]) {
        const ctx = { move: m.move, copy: 0, spot, stops: [], origin: { x: spot.stand.x, y: spot.stand.y, heading: spot.look }, robot: false, dish: dish.id };
        for (const s of stepTimeline(m.id, dish.id)) {
          for (const k of [0.3, 0.5, 0.7]) {
            const t = s.at + s.dur * k;
            const f = move(m.move).frame(ctx, "enter", t, { cycle: 0, cut: false, from: null, stopped: null });
            for (const side of ["L", "R"] as const) {
              const h = f.hands[side];
              if (!h || h.w < 0.6 || s.move === "take" || inOven(h.p)) continue;
              const by = blockerOf(new THREE.Vector3(...h.p), (id) => id.startsWith("studio_stove") && s.station === "studio_stove", stowed(m.move, dish.id, t));
              if (by) hidden.push(`${m.id}/${dish.id} ${s.move} hand ${side} at ${t.toFixed(1)} s behind ${by}`);
            }
            for (const held of f.held) {
              if (!held.at || !FOOD.test(held.kind) || held.opacity < 0.5 || inOven(held.at) || (s.move === "take" && inCabinet(held.at, dish.source))) continue;
              const by = blockerOf(new THREE.Vector3(held.at[0], held.at[1] + 0.03, held.at[2]), () => false, stowed(m.move, dish.id, t));
              if (by) hidden.push(`${m.id}/${dish.id} ${s.move} ${held.kind} at ${t.toFixed(1)} s behind ${by}`);
            }
          }
        }
      }
    expect(hidden).toEqual([]);
  });
});
