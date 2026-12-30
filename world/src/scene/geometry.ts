import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// The one way a drawn mesh's geometry is replaced after it is built. three.js culls every visible mesh by its bounds
// each frame (Frustum.intersectsObject), so a mesh left with no geometry, or with bounds that cannot be computed, stops
// the whole frame: #632 left the beach's stock mesh with a null geometry (mergeGeometries returned null) and the scene
// never drew again. tests/render-bounds.test.ts walks the built scene through three.js's culling and checks that every
// geometry assignment in src goes through here.

type Bounded = THREE.Mesh & { boundingSphere?: THREE.Sphere | null; boundingBox?: THREE.Box3 | null };

/// Gives `mesh` `geo` (an empty geometry when there is none), with its bounds computed, and makes an instanced, batched
/// or skinned mesh measure itself again. The old geometry is left alone: the caller disposes it when it owns it.
export function setGeometry(mesh: THREE.Mesh, geo: THREE.BufferGeometry | null | undefined): THREE.BufferGeometry {
  const g = geo ?? new THREE.BufferGeometry();
  if (g.attributes.position) {
    if (!g.boundingBox) g.computeBoundingBox();
    if (!g.boundingSphere) g.computeBoundingSphere();
  }
  mesh.geometry = g;
  const b = mesh as Bounded;
  if (b.boundingSphere !== undefined) b.boundingSphere = null;
  if (b.boundingBox !== undefined) b.boundingBox = null;
  return g;
}

function plain(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): boolean {
  return !(a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;
}

/// Merges geometries into one, and never returns nothing. Only the attributes every part carries, with the same size,
/// are kept (a piece-id stamp on some parts, or an instanced attribute, would make three.js's merge give up), parts are
/// made non-indexed when they mix, and the bounds are computed.
export function mergeSafe(geos: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (!geos.length) return new THREE.BufferGeometry();
  const names = Object.keys(geos[0].attributes).filter((n) =>
    geos.every((g) => {
      const a = g.attributes[n];
      const b = geos[0].attributes[n];
      return !!a && plain(a) && plain(b) && a.itemSize === b.itemSize && a.normalized === b.normalized && (a.array as ArrayLike<number>).constructor === (b.array as ArrayLike<number>).constructor;
    }),
  );
  const indexed = geos.every((g) => g.index);
  const parts = geos.map((g) => {
    const out = new THREE.BufferGeometry();
    const src = indexed ? g : g.index ? g.toNonIndexed() : g;
    for (const n of names) out.setAttribute(n, src.attributes[n]);
    if (indexed && g.index) out.setIndex(g.index);
    return out;
  });
  const merged = mergeGeometries(parts, false) ?? mergeGeometries(parts.map((p) => {
    const only = new THREE.BufferGeometry();
    only.setAttribute("position", (p.index ? p.toNonIndexed() : p).attributes.position);
    return only;
  }), false) ?? new THREE.BufferGeometry();
  if (merged.attributes.position) {
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
  }
  return merged;
}

/// Replaces `mesh`'s geometry with the merge of `geos`, disposing the one it had.
export function mergeInto(mesh: THREE.Mesh, geos: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const old = mesh.geometry;
  const g = setGeometry(mesh, mergeSafe(geos));
  if (old && old !== g) old.dispose();
  return g;
}

/// A geometry's bounding box, computed when missing; an empty box for a geometry with no positions, never null.
export function geoBox(g: THREE.BufferGeometry): THREE.Box3 {
  if (!g.boundingBox) g.computeBoundingBox();
  return g.boundingBox ?? (g.boundingBox = new THREE.Box3());
}

/// A geometry's bounding sphere, computed when missing; an empty sphere for a geometry with no positions, never null.
export function geoSphere(g: THREE.BufferGeometry): THREE.Sphere {
  if (!g.boundingSphere) g.computeBoundingSphere();
  return g.boundingSphere ?? (g.boundingSphere = new THREE.Sphere());
}
