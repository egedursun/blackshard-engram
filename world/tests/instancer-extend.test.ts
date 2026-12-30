import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { itemPlacements, loadLateItems, pieces } from "../src/items/catalog";
import { buildBatches } from "../src/scene/instancer";
import { loadStation } from "../src/station";

// Growing a BatchedMesh copies every geometry (or instance) buffer it holds. The station's load once grew a batch for
// every part it added, which made adding the station quadratic: over 13 s of frozen main thread at launch, before the
// panel could even sign in. Each batch now grows at most once per `extend`.
describe("adding pieces to the batches", () => {
  afterEach(() => vi.restoreAllMocks());

  it("grows each batch at most once for the whole station, and ends exactly as one build of everything", async () => {
    await loadLateItems();
    const house = pieces(itemPlacements());
    const station = loadStation().pieces;
    const items = buildBatches(house);
    const grown = new Map<THREE.BatchedMesh, number>();
    const count = (mesh: THREE.BatchedMesh) => grown.set(mesh, (grown.get(mesh) ?? 0) + 1);
    const geo = THREE.BatchedMesh.prototype.setGeometrySize;
    const inst = THREE.BatchedMesh.prototype.setInstanceCount;
    vi.spyOn(THREE.BatchedMesh.prototype, "setGeometrySize").mockImplementation(function (this: THREE.BatchedMesh, v: number, i: number) {
      count(this);
      return geo.call(this, v, i);
    });
    vi.spyOn(THREE.BatchedMesh.prototype, "setInstanceCount").mockImplementation(function (this: THREE.BatchedMesh, n: number) {
      count(this);
      return inst.call(this, n);
    });
    items.extend(station);
    vi.restoreAllMocks();
    for (const [mesh, n] of grown) expect(n, mesh.name).toBeLessThanOrEqual(2);
    const fresh = buildBatches([...house, ...station]);
    expect(items.stats.batches).toBe(fresh.stats.batches);
    expect(items.stats.instances).toBe(fresh.stats.instances);
    expect(items.stats.geometries).toBe(fresh.stats.geometries);
    const drawn = (b: ReturnType<typeof buildBatches>) => (b.group.children as THREE.BatchedMesh[]).map((m) => `${m.name} ${m.instanceCount}`).sort();
    expect(drawn(items)).toEqual(drawn(fresh));
  }, 120_000);

  it("keeps every added piece where it was placed", () => {
    const all = pieces(itemPlacements());
    const half = Math.floor(all.length / 2);
    const items = buildBatches(all.slice(0, half));
    items.extend(all.slice(half));
    const fresh = buildBatches(all);
    const at = (b: ReturnType<typeof buildBatches>) => {
      const out: string[] = [];
      const m = new THREE.Matrix4();
      for (const mesh of b.group.children as THREE.BatchedMesh[])
        for (let i = 0; i < mesh.instanceCount; i++) {
          mesh.getMatrixAt(i, m);
          out.push(`${mesh.name} ${m.elements.map((e) => e.toFixed(3)).join(",")}`);
        }
      return out.sort();
    };
    expect(at(items)).toEqual(at(fresh));
  });
});
