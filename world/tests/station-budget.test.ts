import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { loadLateItems } from "../src/items/catalog";
import { BUDGETS } from "../src/perf-budgets";
import { loadStation } from "../src/station";

function cost(root: THREE.Object3D): { draws: number; triangles: number; by: [string, number][] } {
  let draws = 0;
  let triangles = 0;
  const by = new Map<string, number>();
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const passes = (Array.isArray(m.material) ? m.material.length : 1) * (m.castShadow ? 2 : 1);
    draws += passes;
    const g = m.geometry;
    triangles += ((g.index ? g.index.count : g.attributes.position.count) / 3) * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1);
    const path: string[] = [];
    for (let p: THREE.Object3D | null = o; p && p !== root; p = p.parent) path.push(p.name || p.type);
    const key = path.reverse().slice(0, 3).join("/");
    by.set(key, (by.get(key) ?? 0) + passes);
  });
  return { draws, triangles: Math.round(triangles), by: [...by].sort((a, b) => b[1] - a[1]).slice(0, 12) };
}

describe("the station stays inside its draw and triangle budget", () => {
  it("draws the loaded station, its venues and their robots within the budget, shadow pass included", async () => {
    await loadLateItems();
    const c = cost(loadStation().group);
    expect(c.draws, JSON.stringify(c.by)).toBeLessThanOrEqual(BUDGETS.stationDraws);
    expect(c.triangles, JSON.stringify(c.by)).toBeLessThanOrEqual(BUDGETS.stationTriangles);
  });
});
