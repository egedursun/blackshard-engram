import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { loadLateItems } from "../src/items/catalog";
import { loadStation } from "../src/station";

// Every venue's sliding door leaves are drawn together by the station (station/venues/doors.ts `doorLeaves`): one
// instanced unit block per material for all doors, each block placed by its leaf, so a new venue's doors add no draw.
describe("the station's door leaves", () => {
  it("draws every venue's leaves as one instanced block per material, and nothing else of a door", async () => {
    await loadLateItems();
    const s = loadStation();
    const doors = s.group.getObjectByName("station.doors")!;
    const meshes = doors.children as THREE.InstancedMesh[];
    expect(meshes.every((m) => m.isInstancedMesh)).toBe(true);
    expect(new Set(meshes.map((m) => m.material)).size).toBe(meshes.length);
    expect(meshes.length).toBeLessThanOrEqual(4);
    const named: string[] = [];
    s.group.traverse((o) => {
      if (/^venue\.door/.test(o.name)) named.push(o.name);
    });
    expect(named, "no venue draws door leaves of its own").toEqual([]);
    const leaves = s.venues.flatMap((v) => v.leaves?.() ?? []);
    expect(new Set(s.venues.flatMap((v) => (v.leaves ? [v] : [])).map((v) => v.group.name)).size).toBeGreaterThanOrEqual(2);
    // Every leaf of every venue is in there: as many blocks as the leaves are built of.
    const blocks = s.venues.flatMap((v) => v.sliding?.blocks() ?? []).reduce((n, l) => n + l.parts.length, 0);
    expect(meshes.reduce((n, m) => n + m.count, 0)).toBe(blocks);
    expect(leaves.length).toBe(s.venues.flatMap((v) => v.sliding?.blocks() ?? []).length);
  });

  it("slides a leaf's blocks with its door and keeps their bounds for the camera's culling", async () => {
    await loadLateItems();
    const s = loadStation();
    const doors = s.group.getObjectByName("station.doors")!.children as THREE.InstancedMesh[];
    const snap = () => doors.map((m) => Array.from(m.instanceMatrix.array));
    const before = snap();
    const galeri = s.venues.find((v) => v.group.name === "galeri")!;
    const d = galeri.doors!()[0];
    s.update(0, 1, [{ x: d.center.x, y: d.center.y - 1 }]);
    expect(galeri.doors!()[0].open).toBeGreaterThan(0);
    const after = snap();
    const moved = after.reduce((n, a, k) => n + a.filter((x, i) => x !== before[k][i]).length, 0);
    expect(moved).toBeGreaterThan(0);
    for (const m of doors) expect(m.boundingSphere).not.toBeNull();
  });
});
