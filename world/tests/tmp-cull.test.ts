import * as THREE from "three";
import { it } from "vitest";
import { loadLateItems } from "../src/items/catalog";
import { loadStation } from "../src/station";
it("cull", async () => {
  await loadLateItems();
  const layer = loadStation();
  const scene = new THREE.Scene();
  scene.add(layer.group);
  layer.update(1, 0.016, [{ x: 0, y: 0 }]);
  scene.updateMatrixWorld(true);
  const cam = new THREE.OrthographicCamera(-80, 80, 60, -60, 0.1, 400);
  cam.position.set(60, 60, 60); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  let n = 0;
  scene.traverseVisible((o: any) => {
    if (!o.isMesh && !o.isInstancedMesh) return;
    try { f.intersectsObject(o); } catch (e: any) { n++; if (n < 6) console.log("CULLERR", o.name, o.type, o.isInstancedMesh ? `count=${o.count} bs=${o.boundingSphere}` : "", "geoBS", o.geometry?.boundingSphere, String(e.stack).split("\n").slice(0, 4).join(" | ")); }
  });
  console.log("CULL errors", n);
}, 600000);
