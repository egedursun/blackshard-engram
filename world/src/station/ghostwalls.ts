import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ISO } from "../scene/camera";
import { GHOSTING, Ghosting, nonSolid, type OwnerParts } from "../scene/occlusion";
import { ghostDepth, ghostMaterial } from "../scene/instancer";

// Seeing the engram through the station, the way the house does it. In the house, a piece of furniture between the
// camera and the engram is hidden and drawn again as a faint ghost (occlusion.ts, instancer.ts). The station's walls,
// partitions, pavilion frames, kerbs and airlock are built into a few merged meshes per material, so they cannot be
// hidden one owner at a time. This splits every such mesh, once, into its pieces: the connected parts of its geometry
// (a wall segment, a post, a beam, a counter run), each with its small attachments (a trim, a cap, a sill), and stamps
// each vertex with its piece's id. A piece that stands between the camera and the engram is then hidden in the merged
// mesh by its id (a discard in the shader, no new draw for the mesh itself) and drawn again as a ghost at the house's
// ghost opacity, with the house's ghost material and depth pass. It works on whatever lies under the station's group,
// so a new venue's scene is covered without registering anything. Pieces in the house's batches (the station's decor
// and venue items) are ghosted by the house's own Ghosting, as before.
export const WALL_GHOST = {
  // Parts whose top is no higher than this lie on the floor (paving, floors, inlays) and never stand in the way.
  flat: 0.05,
  // A part whose box fits inside a bigger part's box grown by this much belongs to it (a trim on a wall).
  attach: 0.05,
  // How many pieces can be hidden at once.
  max: 32,
  // A piece ghosts as soon as it covers any point of the body, and stays a moment after it no longer does.
  // Reach is measured from the piece's box, not its centre, in cover(): a long hull wall is near wherever one stands by it.
  rules: { ...GHOSTING, enter: 1e-3, exit: 0, reach: Infinity },
  reach: 24,
  quantum: 1e-4,
};

// Moving robots and what they carry are not walls; they are left as they are, as in the house. Nor is the sky.
export const NOT_WALLS = /(^|[ >.])(robot|held|service|space)([ >.]|$)/;
// A mesh that must never ghost (a backdrop) sets userData.noGhost.
export const NO_GHOST = "noGhost";

type Piece = { id: number; mesh: THREE.Mesh; instance: number; tris: number[]; parts: OwnerParts; world: Float32Array; local: THREE.Box3[] };

const uniforms = { uHidden: { value: new Float32Array(WALL_GHOST.max) } };
const PATCHED = "ghostWalls";

function chainOf(o: THREE.Object3D): string {
  const out: string[] = [];
  for (let p: THREE.Object3D | null = o; p; p = p.parent) out.unshift(p.name || p.type);
  return out.join(" > ");
}

// Hides the pieces whose ids are in uHidden. Chained after whatever the material already does; idempotent.
export function hideable(material: THREE.Material): void {
  if (material.userData[PATCHED]) return;
  material.userData[PATCHED] = true;
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float pieceId;\nflat varying float vPieceId;").replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvPieceId = pieceId;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uHidden[${WALL_GHOST.max}];\nflat varying float vPieceId;`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n\tif (vPieceId > 0.5) for (int i = 0; i < ${WALL_GHOST.max}; i++) if (abs(uHidden[i] - vPieceId) < 0.5) discard;`);
  };
  material.customProgramCacheKey = () => `${key()}|ghost-walls`;
  material.needsUpdate = true;
}

export function isHideable(material: THREE.Material): boolean {
  return !!material.userData[PATCHED];
}

// A split mesh hides its pieces through its own copy of its material, never the material itself: the station's meshes
// share class materials with the house's item batches, and a batch drawn with the piece-id shader but without the
// pieceId attribute makes WebKit feed the attribute on every draw, which brought the whole-station view to about one
// frame a second. The copy shares the original's colour objects, so the day and night glow (instancer.setGlow) and any
// colour change still reach it, and keeps the original's own shader patch and program key.
const OWN = "ghostWallsOwn";
const owned = new WeakMap<THREE.Material, THREE.Material>();

export function ownMaterial(material: THREE.Material): THREE.Material {
  if (material.userData[OWN]) return material;
  let copy = owned.get(material);
  if (copy) return copy;
  copy = material.clone();
  const from = material as THREE.MeshStandardMaterial;
  const to = copy as THREE.MeshStandardMaterial;
  if (from.color) to.color = from.color;
  if (from.emissive) to.emissive = from.emissive;
  copy.onBeforeCompile = material.onBeforeCompile;
  copy.customProgramCacheKey = material.customProgramCacheKey;
  copy.userData[OWN] = true;
  owned.set(material, copy);
  return copy;
}

// The connected parts of a geometry: triangles that share a vertex position belong together.
function parts(geometry: THREE.BufferGeometry, quantum: number): { tris: number[]; box: THREE.Box3 }[] {
  const pos = geometry.attributes.position;
  const index = geometry.index;
  const n = index ? index.count : pos.count;
  const vert = (k: number) => (index ? index.getX(k) : k);
  const byPos = new Map<string, number>();
  const root: number[] = [];
  const find = (a: number): number => {
    while (root[a] !== a) {
      root[a] = root[root[a]];
      a = root[a];
    }
    return a;
  };
  const keyOf = (v: number) => `${Math.round(pos.getX(v) / quantum)},${Math.round(pos.getY(v) / quantum)},${Math.round(pos.getZ(v) / quantum)}`;
  const nodeOf = (v: number) => {
    const k = keyOf(v);
    let id = byPos.get(k);
    if (id === undefined) {
      id = root.length;
      root.push(id);
      byPos.set(k, id);
    }
    return id;
  };
  const triNode: number[] = [];
  for (let t = 0; t + 2 < n; t += 3) {
    const a = nodeOf(vert(t));
    const b = nodeOf(vert(t + 1));
    const c = nodeOf(vert(t + 2));
    const ra = find(a);
    root[find(b)] = ra;
    root[find(c)] = ra;
    triNode.push(a);
  }
  const groups = new Map<number, { tris: number[]; box: THREE.Box3 }>();
  const v = new THREE.Vector3();
  triNode.forEach((node, i) => {
    const r = find(node);
    let g = groups.get(r);
    if (!g) {
      g = { tris: [], box: new THREE.Box3() };
      groups.set(r, g);
    }
    g.tris.push(i);
    for (let k = 0; k < 3; k++) g.box.expandByPoint(v.fromBufferAttribute(pos, vert(i * 3 + k)));
  });
  return [...groups.values()];
}

export class StationWalls {
  readonly pieces = new Map<string, Piece>();
  readonly index = new Map<string, OwnerParts>();
  readonly group = new THREE.Group();
  private readonly ghosting: Ghosting;
  private readonly ghosts = new Set<string>();
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  private readonly ghostMats = new Map<string, THREE.Material>();
  private next = 1;

  // `later`: the caller registers `root` itself, a step at a time (registering), as the live screen's station load does.
  constructor(root: THREE.Object3D, later = false) {
    this.group.name = "station.ghosts";
    if (!later) this.register(root);
    root.add(this.group);
    this.ghosting = new Ghosting(this.index, WALL_GHOST.rules, (id, _parts, points) => this.cover(id, points));
  }

  // Splits every solid mesh under `root` into pieces, stamps their ids and makes its materials able to hide them.
  // Also used for the house's own walls, which stand between the camera and an engram on the station's floor or in the
  // airlock just as a station wall does.
  register(root: THREE.Object3D): void {
    for (const _ of this.registering(root));
  }

  // The same, yielding after every `every` meshes so a long station split never holds the main thread.
  *registering(root: THREE.Object3D, every = 24): Generator<void, void> {
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material) || nonSolid(mesh.name) || NOT_WALLS.test(chainOf(mesh))) return;
      for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (p.userData[NO_GHOST]) return;
      const m = mesh.material as THREE.Material;
      if (m.opacity < 1 || (m as THREE.ShaderMaterial).isShaderMaterial) return;
      meshes.push(mesh);
    });
    for (const [n, mesh] of meshes.entries()) {
      if (n > 0 && n % every === 0) yield;
      const inst = mesh as THREE.InstancedMesh;
      const count = inst.isInstancedMesh ? inst.count : 1;
      const found = parts(mesh.geometry, WALL_GHOST.quantum);
      // Small parts join the bigger part whose box holds them.
      const big = found.filter((p) => p.box.clone().applyMatrix4(mesh.matrixWorld).max.y > WALL_GHOST.flat).sort((a, b) => volume(b.box) - volume(a.box));
      const owner = new Map<(typeof found)[number], (typeof found)[number]>();
      for (let i = 0; i < big.length; i++) {
        const p = big[i];
        const host = big.slice(0, i).find((q) => !owner.has(q) && q.box.clone().expandByScalar(WALL_GHOST.attach).containsBox(p.box));
        if (host) owner.set(p, host);
      }
      const ids = new Float32Array(mesh.geometry.attributes.position.count);
      // Sized for every instance the mesh can hold, not only those shown now (a sandcastle starts with none).
      const perInstance = inst.isInstancedMesh ? new Float32Array(Math.max(count, inst.instanceMatrix.count)) : null;
      const mi = new THREE.Matrix4();
      for (let k = 0; k < count; k++) {
        const world = mesh.matrixWorld.clone();
        if (inst.isInstancedMesh) {
          inst.getMatrixAt(k, mi);
          world.multiply(mi);
        }
        // An instance is one piece; a plain mesh has one piece per standing part.
        const heads = inst.isInstancedMesh ? [big[0]].filter(Boolean) : big.filter((p) => !owner.has(p));
        for (const head of heads) {
          const members = inst.isInstancedMesh ? big : big.filter((p) => p === head || owner.get(p) === head);
          const id = this.next++;
          const tris = members.flatMap((p) => p.tris);
          const boxes = members.map((p) => p.box.clone().applyMatrix4(world));
          const box = boxes.reduce((a, b) => a.union(b), new THREE.Box3());
          const world3 = new Float32Array(tris.length * 9);
          const pos = mesh.geometry.attributes.position;
          const index = mesh.geometry.index;
          const v = new THREE.Vector3();
          tris.forEach((t, i) => {
            for (let c = 0; c < 3; c++) {
              v.fromBufferAttribute(pos, index ? index.getX(t * 3 + c) : t * 3 + c).applyMatrix4(world);
              world3.set([v.x, v.y, v.z], i * 9 + c * 3);
            }
          });
          this.pieces.set(`w${id}`, { id, mesh, instance: k, tris, parts: { box, parts: boxes }, world: world3, local: members.map((p) => p.box.clone()) });
          this.index.set(`w${id}`, { box, parts: boxes });
          if (perInstance) perInstance[k] = id;
          else for (const t of tris) for (let v = 0; v < 3; v++) ids[mesh.geometry.index ? mesh.geometry.index.getX(t * 3 + v) : t * 3 + v] = id;
        }
      }
      // Instanced meshes can share one geometry: its ids stay long enough for the largest of them.
      const had = mesh.geometry.attributes.pieceId as THREE.InstancedBufferAttribute | undefined;
      if (perInstance && had?.isInstancedBufferAttribute && had.count > perInstance.length) {
        const longer = new Float32Array(had.count);
        longer.set(perInstance);
        mesh.geometry.setAttribute("pieceId", new THREE.InstancedBufferAttribute(longer, 1));
      } else if (perInstance) mesh.geometry.setAttribute("pieceId", new THREE.InstancedBufferAttribute(perInstance, 1));
      else mesh.geometry.setAttribute("pieceId", new THREE.BufferAttribute(ids, 1));
      mesh.material = ownMaterial(mesh.material as THREE.Material);
      hideable(mesh.material as THREE.Material);
    }
  }

  // An instanced mesh whose instances move (the station's sliding door leaves, station/venues/doors.ts) tells the walls
  // after they moved, so each of its pieces is measured, hit and ghosted where it stands now, not where it stood at load.
  moved(mesh: THREE.InstancedMesh): void {
    mesh.updateMatrixWorld();
    const mi = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const pos = mesh.geometry.attributes.position;
    const index = mesh.geometry.index;
    let shownMoved = false;
    for (const [key, p] of this.pieces) {
      if (p.mesh !== mesh) continue;
      mesh.getMatrixAt(p.instance, mi);
      const world = mesh.matrixWorld.clone().multiply(mi);
      const boxes = p.local.map((b) => b.clone().applyMatrix4(world));
      p.parts = { box: boxes.reduce((a, b) => a.union(b), new THREE.Box3()), parts: boxes };
      this.index.set(key, p.parts);
      p.tris.forEach((t, i) => {
        for (let c = 0; c < 3; c++) {
          v.fromBufferAttribute(pos, index ? index.getX(t * 3 + c) : t * 3 + c).applyMatrix4(world);
          p.world.set([v.x, v.y, v.z], i * 9 + c * 3);
        }
      });
      this.geometries.get(key)?.dispose();
      this.geometries.delete(key);
      if (this.ghosts.has(key)) shownMoved = true;
    }
    // A ghost of a moved piece is drawn again where the piece now stands on the next update.
    if (shownMoved) this.ghosts.clear();
  }

  // The pieces that stand between the camera and these body points right now, before any hold or fade.
  blocking(points: THREE.Vector3[]): string[] {
    const out: string[] = [];
    for (const id of this.index.keys()) if (this.cover(id, points) > 0) out.push(id);
    return out;
  }

  // The share of body points whose ray to the camera meets one of the piece's triangles (its box first, as a cheap reject).
  cover(id: string, points: THREE.Vector3[]): number {
    const p = this.pieces.get(id)!;
    // A piece hidden right now (a venue part that only shows at night, say) is in nobody's way.
    for (let o: THREE.Object3D | null = p.mesh; o; o = o.parent) if (!o.visible) return 0;
    const near = p.parts.box;
    const q0 = points[0];
    if (!q0 || Math.max(near.min.x - q0.x, q0.x - near.max.x, near.min.z - q0.z, q0.z - near.max.z) > WALL_GHOST.reach) return 0;
    const ray = new THREE.Ray(new THREE.Vector3(), ISO);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const hit = new THREE.Vector3();
    const w = p.world;
    let n = 0;
    for (const q of points) {
      ray.origin.copy(q);
      if (!ray.intersectsBox(p.parts.box)) continue;
      for (let i = 0; i < w.length; i += 9) {
        a.set(w[i], w[i + 1], w[i + 2]);
        b.set(w[i + 3], w[i + 4], w[i + 5]);
        c.set(w[i + 6], w[i + 7], w[i + 8]);
        if (ray.intersectTriangle(a, b, c, false, hit) && hit.distanceTo(q) >= 0.02) {
          n++;
          break;
        }
      }
    }
    return n / Math.max(1, points.length);
  }

  // Each frame: the engram's body points (none when it is not on the station floor).
  update(points: THREE.Vector3[] | null, at: { x: number; z: number }, time: number): boolean {
    const shown = points ? this.ghosting.update(points, at, time, new Set()) : new Set<string>();
    if (!points) for (const id of [...this.ghosting.shown]) this.ghosting.shown.delete(id);
    const next = [...shown].slice(0, WALL_GHOST.max);
    const changed = next.length !== this.ghosts.size || next.some((id) => !this.ghosts.has(id));
    if (!changed) return false;
    this.ghosts.clear();
    for (const id of next) this.ghosts.add(id);
    const hidden = uniforms.uHidden.value;
    hidden.fill(0);
    next.forEach((id, k) => (hidden[k] = this.pieces.get(id)!.id));
    // The ghosts of all hidden pieces drawn with one material share one mesh (and one depth pass), so ghosting a whole
    // wall run costs two draws per material, not two per piece.
    for (const g of this.group.children) for (const m of g.children) (m as THREE.Mesh).geometry.dispose();
    this.group.clear();
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const id of next) {
      const p = this.pieces.get(id)!;
      const m = p.mesh.material as THREE.Material;
      byMaterial.set(m, [...(byMaterial.get(m) ?? []), this.ghostGeometry(id)]);
    }
    for (const [material, geos] of byMaterial) {
      const merged = geos.length === 1 ? geos[0].clone() : mergeGeometries(geos, false);
      if (!merged) continue;
      const g = new THREE.Group();
      g.name = `ghost.${material.name || material.uuid}`;
      const mesh = new THREE.Mesh(merged, ghostMaterial(material, this.ghostMats));
      mesh.renderOrder = 1;
      const depth = new THREE.Mesh(merged, ghostDepth);
      depth.renderOrder = 0;
      for (const m of [depth, mesh]) {
        m.castShadow = false;
        m.receiveShadow = false;
        g.add(m);
      }
      this.group.add(g);
    }
    return true;
  }

  shown(): string[] {
    return [...this.ghosts];
  }

  // A piece's own triangles in world space, kept once made.
  private ghostGeometry(key: string): THREE.BufferGeometry {
    let out = this.geometries.get(key);
    if (out) return out;
    const p = this.pieces.get(key)!;
    const src = p.mesh.geometry;
    const index = src.index;
    out = new THREE.BufferGeometry();
    for (const name of ["position", "normal", "color"]) {
      const a = src.attributes[name] as THREE.BufferAttribute | undefined;
      if (!a) continue;
      const arr = new Float32Array(p.tris.length * 3 * a.itemSize);
      let w = 0;
      for (const t of p.tris)
        for (let v = 0; v < 3; v++) {
          const i = index ? index.getX(t * 3 + v) : t * 3 + v;
          for (let c = 0; c < a.itemSize; c++) arr[w++] = a.getComponent(i, c);
        }
      out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
    }
    const world = p.mesh.matrixWorld.clone();
    const inst = p.mesh as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      const mi = new THREE.Matrix4();
      inst.getMatrixAt(p.instance, mi);
      world.multiply(mi);
    }
    out.applyMatrix4(world);
    this.geometries.set(key, out);
    return out;
  }
}

function volume(b: THREE.Box3): number {
  const s = b.getSize(new THREE.Vector3());
  return s.x * s.y * s.z;
}
