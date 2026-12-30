import * as THREE from "three";

// Culling the house's batches by floor cells instead of by instance. three.js's BatchedMesh tests every instance's
// bounding sphere against the camera on every pass (the main draw, the shadow map, a mirror) and rebuilds its draw list
// each time: about 12,400 instances twice a frame, which held the whole-station view near 40 frames a second while the
// GPU sat half idle. Here the instances are grouped once into square floor cells; a pass tests the cells' boxes (a few
// dozen) and keeps a draw list per camera, rebuilt only when that camera's set of visible cells or an instance's
// visibility changes. What is drawn is the same set of instances whose cell meets the view, a superset of what the
// per-instance test kept, so nothing on screen is ever left out.
export const CELLS = { size: 12 };

type Info = { visible: boolean; active: boolean; geometryIndex: number };
type Internals = THREE.BatchedMesh & {
  _instanceInfo: Info[];
  _geometryInfo: { start: number; count: number }[];
  _multiDrawStarts: Int32Array;
  _multiDrawCounts: Int32Array;
  _multiDrawCount: number;
  _mergedDrawCount: number;
  _multiDrawBytesPerElement: number;
  _visibilityChanged: boolean;
  _indirectTexture: THREE.DataTexture;
  _updateDrawParameters(camera: THREE.Camera, geometry: THREE.BufferGeometry, material: THREE.Material, format?: string): void;
};
// A camera's own draw list: its starts and counts, and its own copy of the batch's indirect texture (which instance each
// draw is), so a frame that draws the main view and then the shadow map swaps references instead of re-uploading.
type List = { key: string; version: number; starts: Int32Array; counts: Int32Array; texture: THREE.DataTexture; n: number };

const frustum = new THREE.Frustum();
const m4 = new THREE.Matrix4();
const sphere = new THREE.Sphere();

export type Culled = { cells(): number; lists(): number; rebuilds(): number };

/// Makes `mesh` cull by floor cells of `size` metres. Sorted (transparent) batches keep three.js's own path.
export function cellCulled(mesh: THREE.BatchedMesh, size = CELLS.size): Culled {
  const m = mesh as Internals;
  const own = Object.getPrototypeOf(m)._updateDrawParameters as Internals["_updateDrawParameters"];
  let cells: { box: THREE.Box3; members: Int32Array }[] = [];
  let built = -1;
  let version = 0;
  let rebuilt = 0;
  const lists = new WeakMap<THREE.Camera, List>();
  let made = 0;

  const group = () => {
    const at = new Map<string, number[]>();
    const boxes = new Map<string, THREE.Box3>();
    const info = m._instanceInfo;
    for (let i = 0; i < info.length; i++) {
      if (!info[i].active) continue;
      m.getMatrixAt(i, m4);
      if (!m.getBoundingSphereAt(info[i].geometryIndex, sphere)) continue;
      sphere.applyMatrix4(m4);
      const key = `${Math.floor(sphere.center.x / size)},${Math.floor(sphere.center.z / size)}`;
      (at.get(key) ?? at.set(key, []).get(key)!).push(i);
      const box = boxes.get(key) ?? boxes.set(key, new THREE.Box3()).get(key)!;
      box.expandByPoint(sphere.center.clone().subScalar(sphere.radius)).expandByPoint(sphere.center.clone().addScalar(sphere.radius));
    }
    cells = [...at].map(([key, members]) => ({ box: boxes.get(key)!, members: Int32Array.from(members) }));
    built = info.length;
    version++;
  };

  m.perObjectFrustumCulled = false;
  m._updateDrawParameters = (camera, geometry, material, format = "multiDraw") => {
    if (format !== "multiDraw" || m.sortObjects || (material as THREE.MeshBasicMaterial).wireframe) {
      m.perObjectFrustumCulled = true;
      own.call(m, camera, geometry, material, format);
      m.perObjectFrustumCulled = false;
      return;
    }
    if (m._instanceInfo.length !== built) group();
    if (m._visibilityChanged) {
      version++;
      m._visibilityChanged = false;
    }
    m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(m.matrixWorld);
    frustum.setFromProjectionMatrix(m4, camera.coordinateSystem, (camera as THREE.Camera & { reversedDepth?: boolean }).reversedDepth);
    let key = "";
    for (let c = 0; c < cells.length; c++) if (frustum.intersectsBox(cells[c].box)) key += `${c},`;
    const index = geometry.getIndex();
    const bytes = index === null ? 1 : index.array.BYTES_PER_ELEMENT;
    let list = lists.get(camera);
    if (!list || list.key !== key || list.version !== version || list.starts.length < m._instanceInfo.length) {
      const total = m._instanceInfo.length;
      if (!list || list.starts.length < total) {
        list?.texture.dispose();
        const side = Math.ceil(Math.sqrt(total));
        const texture = new THREE.DataTexture(new Uint32Array(side * side), side, side, THREE.RedIntegerFormat, THREE.UnsignedIntType);
        list = { key, version, starts: new Int32Array(total), counts: new Int32Array(total), texture, n: 0 };
        lists.set(camera, list);
        made++;
      }
      const ids = list.texture.image.data as Uint32Array;
      const info = m._instanceInfo;
      const geos = m._geometryInfo;
      let n = 0;
      for (let c = 0; c < cells.length; c++) {
        if (!frustum.intersectsBox(cells[c].box)) continue;
        for (const i of cells[c].members) {
          const it = info[i];
          if (!it.visible || !it.active) continue;
          const g = geos[it.geometryIndex];
          list.starts[n] = g.start * bytes;
          list.counts[n] = g.count;
          ids[n] = i;
          n++;
        }
      }
      list.key = key;
      list.version = version;
      list.n = n;
      list.texture.needsUpdate = true;
      rebuilt++;
    }
    m._multiDrawStarts = list.starts;
    m._multiDrawCounts = list.counts;
    m._indirectTexture = list.texture;
    m._multiDrawCount = list.n;
    m._mergedDrawCount = 0;
    m._multiDrawBytesPerElement = bytes;
  };
  return { cells: () => cells.length, lists: () => made, rebuilds: () => rebuilt };
}

/// Culls every opaque batch under `root` by floor cells. Loaded with the station's chunk, off the startup bundle.
export function cullByCells(root: THREE.Object3D, size = CELLS.size): number {
  let n = 0;
  root.traverse((o) => {
    const b = o as THREE.BatchedMesh & { cellCulled?: Culled };
    if (!b.isBatchedMesh || b.sortObjects || b.cellCulled) return;
    b.cellCulled = cellCulled(b, size);
    n++;
  });
  return n;
}
