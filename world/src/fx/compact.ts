import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Live } from "../anim/kits/types";
import { touchedBy } from "./live";

const merged = new Map<string, THREE.BufferGeometry>();

function still(mesh: THREE.Mesh, top: THREE.Object3D, touched: ReadonlySet<THREE.Object3D>): boolean {
  const inst = mesh as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean };
  if (inst.isInstancedMesh || inst.isSkinnedMesh || Array.isArray(mesh.material)) return false;
  const m = mesh.material as THREE.Material & { isShaderMaterial?: boolean };
  if (m.isShaderMaterial || m.transparent || m.opacity < 1 || m.alphaHash) return false;
  if (mesh.geometry.morphAttributes.position || mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  if (mesh.matrixWorld.determinant() <= 0) return false;
  for (let o: THREE.Object3D | null = mesh; o && o !== top; o = o.parent) if (touched.has(o) || !o.visible) return false;
  return true;
}

function shape(g: THREE.BufferGeometry): string {
  return `${g.index ? "i" : "n"}:${Object.keys(g.attributes).sort().join(",")}`;
}

export function compactLive(live: Live): number {
  const top = live.model;
  live.root.updateMatrixWorld(true);
  const touched = new Set(touchedBy(live));
  for (const o of [...touched]) if (o.parent && o.parent !== top && o.parent !== live.root) touched.add(o.parent);
  const toTop = new THREE.Matrix4().copy(top.matrixWorld).invert();
  const groups = new Map<string, THREE.Mesh[]>();
  top.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !still(mesh, top, touched)) return;
    const key = [(mesh.material as THREE.Material).uuid, mesh.castShadow, mesh.receiveShadow, mesh.renderOrder, mesh.frustumCulled, mesh.name.split(".")[0], shape(mesh.geometry)].join("|");
    const list = groups.get(key);
    if (list) list.push(mesh);
    else groups.set(key, [mesh]);
  });
  let saved = 0;
  let k = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const id = `${live.id}:${k++}:${list.length}:${list[0].name}`;
    let geometry = merged.get(id);
    if (!geometry) {
      const parts = list.map((m) => m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toTop, m.matrixWorld)));
      const g = mergeGeometries(parts, false);
      for (const p of parts) p.dispose();
      if (!g) continue;
      g.computeBoundingSphere();
      merged.set(id, g);
      geometry = g;
    }
    const first = list[0];
    const mesh = new THREE.Mesh(geometry, first.material);
    mesh.name = first.name;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder;
    mesh.frustumCulled = first.frustumCulled;
    mesh.userData = { parts: list.length };
    for (const m of list) m.removeFromParent();
    top.add(mesh);
    saved += list.length - 1;
  }
  return saved;
}
