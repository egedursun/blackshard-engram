import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SPECK, cullSpecks, speckled, specksDue, unitsToPx } from "../src/scene/specks";

function scene() {
  const s = new THREE.Scene();
  const fork = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.1), new THREE.MeshBasicMaterial());
  const table = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.75, 0.8), new THREE.MeshBasicMaterial());
  const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), new THREE.MeshBasicMaterial(), 4);
  const hidden = new THREE.Group();
  hidden.visible = false;
  const tucked = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), new THREE.MeshBasicMaterial());
  hidden.add(tucked);
  fork.layers.enable(3);
  s.add(fork, table, crowd, hidden);
  s.updateMatrixWorld(true);
  return { s, fork, table, crowd, tucked };
}

describe("the speck walk runs only when it can change something", () => {
  it("walks on a zoom change and once every few frames, not on every frame", () => {
    const s = speckled();
    expect(specksDue(s, 17.6)).toBe(true);
    let walks = 0;
    for (let i = 0; i < 300; i++) if (specksDue(s, 17.6)) walks++;
    expect(walks).toBe(300 / SPECK.every);
    expect(specksDue(s, 17.6 * 1.5)).toBe(true);
    expect(specksDue(s, 17.6 * 1.5 * 1.01)).toBe(false);
  });
});

describe("specks: meshes below a CSS pixel skip both passes", () => {
  it("moves a sub-pixel mesh off every camera's layers and gives it back its own layers when the view comes close", () => {
    const { s, fork, table, crowd, tucked } = scene();
    const mask = fork.layers.mask;
    const camera = new THREE.OrthographicCamera(-60, 60, 40, -40);
    const sp = speckled();
    const far = unitsToPx(camera, 2112);
    expect(far).toBeCloseTo(17.6, 1);
    expect(cullSpecks(s, sp, far, SPECK.cssPx * 2)).toBe(1);
    expect(fork.layers.test(camera.layers)).toBe(false);
    expect(fork.layers.mask).toBe(1 << SPECK.layer);
    expect(table.layers.test(camera.layers)).toBe(true);
    expect(crowd.layers.test(camera.layers)).toBe(true);
    expect(tucked.layers.test(camera.layers)).toBe(true);
    camera.zoom = 10;
    expect(cullSpecks(s, sp, unitsToPx(camera, 2112), SPECK.cssPx * 2)).toBe(0);
    expect(fork.layers.mask).toBe(mask);
    expect(sp.culled).toBe(0);
  });

  it("runs on every drawn live frame before the mirror, the views and the main draw", () => {
    const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
    expect(main).toMatch(/if \(specksDue\(specks, pxPerUnit\)\) cullSpecks\(stage\.scene, specks, pxPerUnit, SPECK\.cssPx \* stage\.renderer\.getPixelRatio\(\)\);\n\s+mirrorStep\(\);\n\s+viewsStep\(\);\n\s+stage\.renderer\.render\(stage\.scene, stage\.camera\);/);
  });
});
