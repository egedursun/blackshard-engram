import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { loadLateItems } from "../src/items/catalog";
import { buildBatches, classMaterials } from "../src/scene/instancer";
import { loadStation } from "../src/station";
import { isHideable } from "../src/station/ghostwalls";
import { station } from "../src/station/layout";
import { bodyPoints } from "../src/scene/occlusion";

// The whole-station view fell to about one frame a second in WebKit when the station's wall split patched the class
// materials the house's item batches share: every batch then drew with the piece-id shader and no pieceId attribute.
describe("the station's wall ghosting never touches a material the house draws", () => {
  it("leaves every house batch material unpatched, gives each split mesh its own patched copy, and sizes instance ids for every instance", async () => {
    await loadLateItems();
    const layer = loadStation();
    const items = buildBatches(layer.pieces);
    const batchMats = new Set<THREE.Material>(classMaterials());
    items.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) for (const mat of Array.isArray(m.material) ? m.material : [m.material]) batchMats.add(mat);
    });
    expect([...batchMats].filter(isHideable).map((m) => m.name || m.uuid)).toEqual([]);
    let split = 0;
    layer.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material) || !isHideable(m.material)) return;
      split++;
      const mat = m.material as THREE.Material;
      expect(m.geometry.attributes.pieceId, m.name).toBeTruthy();
      expect(batchMats.has(mat), m.name).toBe(false);
      const inst = m as THREE.InstancedMesh;
      if (inst.isInstancedMesh) expect(m.geometry.attributes.pieceId.count, m.name).toBeGreaterThanOrEqual(inst.instanceMatrix.count);
    });
    expect(split).toBeGreaterThan(100);
  });

  it("keeps a split mesh's copy in step with the original's glow and colour", async () => {
    const { ownMaterial } = await import("../src/station/ghostwalls");
    const base = new THREE.MeshStandardMaterial({ color: "#336699", emissive: "#ffffff", emissiveIntensity: 0.6 });
    base.customProgramCacheKey = () => "base-key";
    const copy = ownMaterial(base) as THREE.MeshStandardMaterial;
    expect(copy).not.toBe(base);
    expect(ownMaterial(base)).toBe(copy);
    expect(ownMaterial(copy)).toBe(copy);
    base.emissive.setScalar(0.25);
    base.color.set("#ff0000");
    expect(copy.emissive.r).toBeCloseTo(0.25);
    expect(copy.color.getHexString()).toBe("ff0000");
    expect(copy.customProgramCacheKey()).toBe("base-key");
  });
});

describe("walking into the station never costs a long main-thread task", () => {
  it("decides the station's wall ghosts for a body anywhere in the station within a few milliseconds a frame", async () => {
    await loadLateItems();
    const layer = loadStation();
    const [x0, z0, x1, z1] = station.hull;
    const ms: number[] = [];
    let t = 0;
    for (let i = 0; i < 400; i++) {
      const x = x0 + ((x1 - x0) * (i % 40 + 0.5)) / 40;
      const z = z0 + ((z1 - z0) * (Math.floor(i / 40) + 0.5)) / 10;
      const s = performance.now();
      layer.walls.update(bodyPoints(x, z), { x, z }, (t += 1 / 60));
      ms.push(performance.now() - s);
    }
    ms.sort((a, b) => a - b);
    // Measured at p50 0.23 ms and p95 2 ms on the owner's Mac (p95 9.7 ms at a load of 78). The median holds steady
    // under load; a step that walked every wall triangle for every body point would take hundreds of milliseconds.
    expect(ms[Math.floor(ms.length * 0.5)]).toBeLessThan(4);
    expect(ms[Math.floor(ms.length * 0.95)]).toBeLessThan(40);
  });
});
