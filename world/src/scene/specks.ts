import type * as THREE from "three";

// A mesh whose whole bounding sphere spans less than one CSS pixel on screen draws at most a sub-pixel speck. While
// it is that small it moves to a layer no camera sees, so neither the main nor the shadow pass spends a draw on it,
// and it comes back with its own layers as soon as the view is close enough for it to show.
// The walk runs again when the zoom changes by more than `zoom` or after `every` frames, for meshes added since.
export const SPECK = { cssPx: 1, layer: 30, every: 30, zoom: 0.02 };

export type Speckled = { culled: number; kept: WeakMap<THREE.Object3D, number>; px: number; frames: number };

export function speckled(): Speckled {
  return { culled: 0, kept: new WeakMap(), px: 0, frames: 0 };
}

/// Walks the scene only when the zoom moved or `SPECK.every` frames passed; most frames cost one comparison.
export function specksDue(s: Speckled, pxPerUnit: number): boolean {
  s.frames++;
  if (s.frames < SPECK.every && Math.abs(pxPerUnit - s.px) <= s.px * SPECK.zoom) return false;
  s.frames = 0;
  s.px = pxPerUnit;
  return true;
}

export function unitsToPx(camera: Pick<THREE.OrthographicCamera, "left" | "right" | "zoom">, canvasPx: number): number {
  const span = (camera.right - camera.left) / (camera.zoom || 1);
  return span > 0 ? canvasPx / span : 0;
}

export function cullSpecks(root: THREE.Object3D, s: Speckled, pxPerUnit: number, minPx: number): number {
  let culled = 0;
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh & { isInstancedMesh?: boolean; isBatchedMesh?: boolean; isSkinnedMesh?: boolean };
    if (!m.isMesh || m.isInstancedMesh || m.isBatchedMesh || m.isSkinnedMesh) return;
    const g = m.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const r = g.boundingSphere ? g.boundingSphere.radius : Infinity;
    const small = 2 * r * m.matrixWorld.getMaxScaleOnAxis() * pxPerUnit < minPx;
    const was = s.kept.get(m);
    if (small) {
      if (was === undefined) {
        s.kept.set(m, m.layers.mask);
        m.layers.set(SPECK.layer);
      }
      culled++;
    } else if (was !== undefined) {
      m.layers.mask = was;
      s.kept.delete(m);
    }
  });
  s.culled = culled;
  return culled;
}
