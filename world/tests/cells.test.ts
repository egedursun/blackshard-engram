import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CELLS, cellCulled, cullByCells } from "../src/station/cells";

type Drawn = THREE.BatchedMesh & {
  _multiDrawCount: number;
  _multiDrawStarts: Int32Array;
  _multiDrawCounts: Int32Array;
  _indirectTexture: THREE.DataTexture;
  _updateDrawParameters(camera: THREE.Camera, geometry: THREE.BufferGeometry, material: THREE.Material, format?: string): void;
};

// A 60 m square of 900 boxes, 2 m apart, in one batch.
function field(): Drawn {
  const box = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const mesh = new THREE.BatchedMesh(900, 24 * 900, 36 * 900, new THREE.MeshStandardMaterial()) as Drawn;
  // As the instancer makes an opaque batch: three.js sorts by default, the house batches do not.
  mesh.sortObjects = false;
  const id = mesh.addGeometry(box);
  for (let x = 0; x < 30; x++)
    for (let z = 0; z < 30; z++) {
      const i = mesh.addInstance(id);
      mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x * 2 + 0.5, 0.25, z * 2 + 0.5));
    }
  mesh.updateMatrixWorld(true);
  return mesh;
}

function camera(x0: number, z0: number, x1: number, z1: number): THREE.OrthographicCamera {
  const c = new THREE.OrthographicCamera(x0, x1, -z0, -z1, 0.1, 100);
  c.position.set(0, 50, 0);
  c.up.set(0, 0, -1);
  c.lookAt(0, 0, 0);
  c.updateMatrixWorld();
  c.updateProjectionMatrix();
  return c;
}

function drawnIds(mesh: Drawn): Set<number> {
  const ids = mesh._indirectTexture.image.data as Uint32Array;
  expect(mesh._multiDrawStarts.length).toBeGreaterThanOrEqual(mesh._multiDrawCount);
  return new Set(Array.from(ids.subarray(0, mesh._multiDrawCount)));
}

function perInstance(mesh: Drawn, cam: THREE.Camera): Set<number> {
  const copy = field();
  for (let i = 0; i < 900; i++) copy.setVisibleAt(i, mesh.getVisibleAt(i));
  copy._updateDrawParameters(cam, copy.geometry, copy.material as THREE.Material);
  return drawnIds(copy);
}

describe("the house batches cull by floor cells", () => {
  it("draws every instance three.js's own per-instance test would draw, and only instances of the cells in view", () => {
    const mesh = field();
    const culled = cellCulled(mesh);
    const cam = camera(10, 10, 30, 30);
    mesh._updateDrawParameters(cam, mesh.geometry, mesh.material as THREE.Material);
    const drawn = drawnIds(mesh);
    const exact = perInstance(mesh, cam);
    for (const i of exact) expect(drawn.has(i)).toBe(true);
    expect(drawn.size).toBeLessThan(900);
    expect(culled.cells()).toBe(Math.ceil(60 / CELLS.size) ** 2);
    const whole = camera(-5, -5, 65, 65);
    mesh._updateDrawParameters(whole, mesh.geometry, mesh.material as THREE.Material);
    expect(drawnIds(mesh).size).toBe(900);
  });

  it("rebuilds a camera's list only when its visible cells or an instance's visibility change", () => {
    const mesh = field();
    const culled = cellCulled(mesh);
    const cam = camera(10, 10, 30, 30);
    const shadow = camera(0, 0, 20, 20);
    for (let f = 0; f < 10; f++) {
      mesh._updateDrawParameters(cam, mesh.geometry, mesh.material as THREE.Material);
      mesh._updateDrawParameters(shadow, mesh.geometry, mesh.material as THREE.Material);
    }
    expect(culled.rebuilds()).toBe(2);
    expect(culled.lists()).toBe(2);
    const shadowTexture = mesh._indirectTexture;
    const uploads = shadowTexture.version;
    mesh._updateDrawParameters(cam, mesh.geometry, mesh.material as THREE.Material);
    mesh._updateDrawParameters(shadow, mesh.geometry, mesh.material as THREE.Material);
    expect(mesh._indirectTexture).toBe(shadowTexture);
    expect(shadowTexture.version).toBe(uploads);
    mesh.setVisibleAt(5, false);
    mesh._updateDrawParameters(shadow, mesh.geometry, mesh.material as THREE.Material);
    expect(drawnIds(mesh).has(5)).toBe(false);
    expect(culled.rebuilds()).toBe(3);
    cam.position.x += 0.5;
    cam.updateMatrixWorld();
    mesh._updateDrawParameters(cam, mesh.geometry, mesh.material as THREE.Material);
    expect(culled.rebuilds()).toBe(4);
  });

  it("culls every opaque batch under a group once, and leaves sorted (transparent) batches to three.js", () => {
    const group = new THREE.Group();
    const opaque = field();
    const glass = field();
    glass.sortObjects = true;
    group.add(opaque, glass);
    expect(cullByCells(group)).toBe(1);
    expect(cullByCells(group)).toBe(0);
    expect(opaque.perObjectFrustumCulled).toBe(false);
    expect(glass.perObjectFrustumCulled).toBe(true);
  });

  it("is applied to the house's batches when the station loads, from the station's own chunk", () => {
    const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
    // stationFor (station/stepwise.ts) has extended the batches with the station's pieces when it resolves.
    expect(main).toMatch(/= await m\.stationFor\(items, [^\n]+\n(\s+.+\n){0,4}?\s+m\.cullByCells\(items\.group\);/);
    expect(readFileSync(join(__dirname, "..", "src", "station", "index.ts"), "utf8")).toMatch(/export \{ cullByCells \} from "\.\/cells";/);
  });
});
