import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { levelProps } from "../src/anim/kits/drinks/level";
import type { Solved } from "../src/anim/frame";
import { heldLayer, type HeldLayer } from "../src/fx/held";
import { DRAIN_STEPS, FILL_STEPS, drainKind, fillKind } from "../src/fx/props/beverages";
import { ESPRESSO_STEPS, espressoKind } from "../src/fx/props/salon";

// A drink between two of its stepped level props is drawn as one vessel (fx/held.ts, Held.blend): the vessel once and
// whole, and one drink surface, at the level, that moves with it. Two props faded over each other showed the cup
// see-through and two surfaces mid-step (the owner's vessel rule: cups stay open and fill, seen close).

const VESSELS: { name: string; steps: number; kindAt: (level: number) => string; low: number }[] = [
  { name: "a café glass of water", steps: FILL_STEPS, kindAt: (l) => fillKind("water", l), low: 0.1 },
  { name: "an espresso", steps: ESPRESSO_STEPS, kindAt: espressoKind, low: 0.1 },
  { name: "the cooking studio's jug", steps: DRAIN_STEPS, kindAt: (l) => drainKind("bev.jug", l), low: 0.4 },
];

const FULL_ONLY = /^prop\.(top|garnish)$/;

function frame(held: Solved["held"]): Solved {
  return { x: 0, y: 0, heading: 0, held, opacity: 1, skeleton: {}, pose: {}, reach: {}, marks: [], eyes: 0, lids: 0, rootY: 0 } as unknown as Solved;
}

function at(layer: HeldLayer, v: (typeof VESSELS)[number], level: number): void {
  layer.update(frame(levelProps(level, v.steps, v.kindAt).map((x) => ({ kind: x.kind, hand: null, opacity: x.opacity, at: [0, 1, 0], rot: [0, 0, 0], ...(x.blend ? { blend: x.blend } : {}) }))));
  layer.group.updateMatrixWorld(true);
}

function shownMeshes(layer: HeldLayer): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  layer.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (let q: THREE.Object3D | null = m; q; q = q.parent) if (!q.visible) return;
    out.push(m);
  });
  return out;
}

function surface(meshes: THREE.Mesh[]): number[] {
  const p = new THREE.Vector3();
  return meshes
    .filter((m) => m.name === "prop.fill")
    .map((m) => {
      const pos = m.geometry.getAttribute("position");
      let top = -Infinity;
      for (let i = 0; i < pos.count; i++) top = Math.max(top, p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).y);
      return top;
    });
}

describe("a drink between two of its levels is one vessel", () => {
  for (const v of VESSELS) {
    it(`${v.name}: the vessel is drawn once and whole, with one drink surface, at every level`, () => {
      const layer = heldLayer();
      for (let level = 1; level >= v.low - 1e-9; level -= 0.0125) {
        at(layer, v, level);
        const shown = shownMeshes(layer);
        expect(surface(shown), `${v.name} at ${level.toFixed(4)}`).toHaveLength(1);
        // The vessel's own parts (not the drink, nor what only a full vessel has) come from one prop, at its own opacity.
        const owners = new Set(shown.filter((m) => m.name !== "prop.fill" && !FULL_ONLY.test(m.name) && m.name !== "prop.ice").map((m) => { let q: THREE.Object3D = m; while (q.parent && q.parent !== layer.group) q = q.parent; return q; }));
        expect(owners.size, `${v.name} at ${level.toFixed(4)}`).toBe(1);
        for (const m of shown) {
          if (FULL_ONLY.test(m.name)) continue;
          const mat = m.material as THREE.Material & { userData: { baseOpacity?: number } };
          expect(mat.opacity, `${v.name} at ${level.toFixed(4)}: ${m.name || "a vessel part"}`).toBeCloseTo(mat.userData.baseOpacity ?? 1, 6);
        }
      }
    });

    it(`${v.name}: the drink's surface follows the level smoothly and lies on each step's own surface`, () => {
      const layer = heldLayer();
      const lone = heldLayer();
      const stepSurface = (n: number): number => {
        lone.update(frame([{ kind: v.kindAt(n / v.steps), hand: null, opacity: 1, at: [0, 1, 0], rot: [0, 0, 0] }]));
        lone.group.updateMatrixWorld(true);
        return surface(shownMeshes(lone))[0];
      };
      const lo = Math.round(v.low * v.steps);
      const step = (stepSurface(v.steps) - stepSurface(lo)) / (v.steps - lo);
      let prev: number | null = null;
      for (let level = 1; level >= v.low - 1e-9; level -= 0.001) {
        at(layer, v, level);
        const y = surface(shownMeshes(layer))[0];
        if (prev !== null) {
          expect(y, `${v.name} at ${level.toFixed(4)}`).toBeLessThanOrEqual(prev + 1e-6);
          expect(prev - y, `${v.name} at ${level.toFixed(4)}`).toBeLessThan(step * 0.05);
        }
        prev = y;
      }
      for (let n = lo; n <= v.steps; n++) {
        at(layer, v, n / v.steps);
        expect(surface(shownMeshes(layer))[0], `${v.name} at step ${n}`).toBeCloseTo(stepSurface(n), 5);
      }
    });
  }
});
