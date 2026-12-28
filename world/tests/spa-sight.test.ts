import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { move } from "../src/anim/moves";
import { copiesOf } from "../src/anim/spots";
import { headWorld } from "../src/anim/face";
import { solve, worldJoint, type Frame } from "../src/anim/frame";
import { steamPuff } from "../src/anim/kits/spa/fx";
import { SWIM_LOOP } from "../src/anim/kits/spa/swim";
import { POOL, STEAM, TUB } from "../src/items/spa/dims";
import { loadLateItems } from "../src/items/catalog";
import { ISO } from "../src/scene/camera";
import type { Phase } from "../src/anim/kits/types";
import { blockerOf } from "./sightline";

beforeAll(async () => {
  await loadLateItems();
});

const UNDER = 0.35;

function ctxOf(id: string) {
  const m = move(id);
  const spot = copiesOf(m.item!)[0];
  return { m, spot, ctx: { move: id, copy: 0, spot, stops: [], origin: { x: spot.stand.x, y: spot.stand.y, heading: spot.look }, robot: false } };
}

function points(f: Frame): [string, THREE.Vector3][] {
  const s = solve(f);
  return [
    ["head", new THREE.Vector3(0, 0.12, 0).applyMatrix4(headWorld(f))],
    ["left hand", worldJoint(s, "hand.L")],
    ["right hand", worldJoint(s, "hand.R")],
  ];
}

function hiddenIn(id: string, phase: Phase, span: number, step: number, water: number | null, stopped: { phase: Phase; t: number } | null = null): string[] {
  const { m, ctx } = ctxOf(id);
  const out: string[] = [];
  for (let t = 0; t <= span + 1e-6; t += step) {
    const f = m.frame(ctx, phase, t, { cycle: 0, cut: false, from: null, stopped });
    for (const [what, p] of points(f)) {
      const by = blockerOf(p);
      if (by) out.push(`${id} ${phase} ${what} at ${t.toFixed(1)} s behind ${by}`);
      if (water !== null && f.rootY !== undefined && f.rootY < water) {
        if (what === "head" && p.y < water + 0.02) out.push(`${id} ${phase} head under the water at ${t.toFixed(1)} s (${p.y.toFixed(2)})`);
        if (what !== "head" && p.y < water - UNDER) out.push(`${id} ${phase} ${what} ${(water - p.y).toFixed(2)} m deep at ${t.toFixed(1)} s`);
      }
    }
  }
  return out;
}

function through(o: THREE.Vector3, box: THREE.Box3): boolean {
  return new THREE.Ray(o, ISO).intersectsBox(box);
}

describe("the engram stays in view in the spa", () => {
  it("swims with the head above the water and the arms in view through it, from the steps, round the laps and back out", () => {
    const { m } = ctxOf("swim");
    expect(m.loop).toBe(SWIM_LOOP);
    const hidden = [
      ...hiddenIn("swim", "enter", m.enter, 0.25, POOL.water),
      ...hiddenIn("swim", "loop", m.loop, 0.2, POOL.water),
      ...[0.3, 0.55, 0.8].flatMap((k) => hiddenIn("swim", "exit", m.exit, 0.4, POOL.water, { phase: "loop", t: m.loop * k })),
    ];
    expect(hidden).toEqual([]);
  });

  it("keeps the head and the hands in view in the jacuzzi, the sauna, the steam room and on the massage table", () => {
    const hidden = [
      ...hiddenIn("jacuzzi", "loop", move("jacuzzi").loop, 0.5, TUB.water),
      ...hiddenIn("sauna", "loop", move("sauna").loop, 0.5, null),
      ...hiddenIn("steam_room", "loop", move("steam_room").loop, 0.5, null),
      ...hiddenIn("massage", "loop", move("massage").loop, 0.5, null),
      ...hiddenIn("massage.chair", "loop", move("massage.chair").loop, 0.5, null),
    ];
    expect(hidden).toEqual([]);
  });

  it("lets at least half the light through the steam to the sitter's head at every moment of the steam", () => {
    const { m, spot, ctx } = ctxOf("steam_room");
    const worst: number[] = [];
    for (let lt = 0; lt < m.loop; lt += 0.5) {
      const head = points(m.frame(ctx, "loop", lt, { cycle: 0, cut: false, from: null, stopped: null }))[0][1];
      let pass = 1;
      for (let i = 0; i < STEAM.puffs; i++) {
        const p = steamPuff(i, lt * 1.37, STEAM.puffs);
        const c = spot.model(p.x, p.y, p.z);
        const h = p.s / 2;
        if (through(head, new THREE.Box3(new THREE.Vector3(c[0] - h, c[1] - h, c[2] - h), new THREE.Vector3(c[0] + h, c[1] + h, c[2] + h)))) pass *= 1 - p.k;
      }
      worst.push(pass);
    }
    expect(Math.min(...worst)).toBeGreaterThanOrEqual(0.5);
  });
});
