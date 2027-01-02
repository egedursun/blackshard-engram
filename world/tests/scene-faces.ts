import * as THREE from "three";

// The scene's drawables as the screen draws them, shared by the z-fighting gates that scan the built scene
// (scene-coplanar.test.ts, first-person-coplanar.test.ts): plain meshes, every instance of an instanced mesh and every
// active instance of a batched mesh, each with its world matrix, its draw range, its instance colour and its world box.
export type Drawable = { name: string; mesh: THREE.Mesh; matrix: THREE.Matrix4; start: number; count: number; colour: string; box: THREE.Box3 };

export function shown(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
  return true;
}

export function drawn(m: THREE.Material): boolean {
  return m.visible && m.colorWrite !== false && m.depthTest !== false && !(m.transparent && m.opacity <= 0);
}

export function chain(o: THREE.Object3D): string {
  const out: string[] = [];
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (q.name) out.unshift(q.name);
  return out.join(" > ");
}

export function drawables(roots: THREE.Object3D[]): Drawable[] {
  const out: Drawable[] = [];
  const c = new THREE.Color();
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !shown(mesh) || Array.isArray(mesh.material) || !drawn(mesh.material)) return;
      const geo = mesh.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const name = chain(mesh);
      const batch = mesh as unknown as THREE.BatchedMesh;
      const inst = mesh as THREE.InstancedMesh;
      if (batch.isBatchedMesh) {
        const info = (batch as unknown as { _instanceInfo: { active: boolean; visible: boolean }[] })._instanceInfo;
        const mi = new THREE.Matrix4();
        for (let i = 0; i < info.length; i++) {
          if (!info[i].active || !info[i].visible) continue;
          const gid = batch.getGeometryIdAt(i);
          const range = batch.getGeometryRangeAt(gid) as { vertexStart: number; vertexCount: number; indexStart: number; indexCount: number };
          batch.getMatrixAt(i, mi);
          const m = mesh.matrixWorld.clone().multiply(mi);
          const box = batch.getBoundingBoxAt(gid, new THREE.Box3())!.clone().applyMatrix4(m);
          batch.getColorAt(i, c);
          const indexed = !!geo.index;
          out.push({ name: `${name}#${i}`, mesh, matrix: m, start: indexed ? range.indexStart : range.vertexStart, count: indexed ? range.indexCount : range.vertexCount, colour: c.getHexString(), box });
        }
        return;
      }
      const n = geo.index ? geo.index.count : geo.attributes.position.count;
      if (inst.isInstancedMesh) {
        const mi = new THREE.Matrix4();
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, mi);
          const m = mesh.matrixWorld.clone().multiply(mi);
          if (inst.instanceColor) inst.getColorAt(i, c);
          out.push({ name: `${name}#${i}`, mesh, matrix: m, start: 0, count: n, colour: inst.instanceColor ? c.getHexString() : "", box: geo.boundingBox!.clone().applyMatrix4(m) });
        }
        return;
      }
      out.push({ name, mesh, matrix: mesh.matrixWorld, start: 0, count: n, colour: "", box: geo.boundingBox!.clone().applyMatrix4(mesh.matrixWorld) });
    });
  }
  return out;
}

