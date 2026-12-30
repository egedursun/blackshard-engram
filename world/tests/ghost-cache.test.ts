import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { pieces } from "../src/items/catalog";
import { ISO } from "../src/scene/camera";
import { FOLIAGE_GHOST_OPACITY, GHOST_CACHE, buildBatches, roleOf, type Piece } from "../src/scene/instancer";
import { bodyPoints, coverage, ownerParts } from "../src/scene/occlusion";

// A ghost merges its piece's parts into new geometries. These keep their number bounded (the GPU's geometry count
// stayed flat before ghosts were merged), keep the shader warm-up from making a ghost for every piece, and keep a
// crown of leaves from ghosting where its leaves do not hide the engram, or as bright summer blades in winter.
const meshesOf = (o: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) out.push(m as THREE.Mesh);
  });
  return out;
};
const layoutOf = (m: THREE.Mesh) =>
  `${(m.material as THREE.Material).userData.crownOf ?? (m.material as THREE.Material).uuid}|${Object.keys(m.geometry.attributes)
    .sort()
    .map((n) => `${n}:${m.geometry.attributes[n].itemSize}`)
    .join(",")}|${!!(m as THREE.InstancedMesh).isInstancedMesh}`;
const WINTER = { winter: 1, spring: 0, summer: 0, autumn: 0 };
const SUMMER = { winter: 0, spring: 0, summer: 1, autumn: 0 };

describe("ghosts", () => {
  const ps = pieces();
  const b = buildBatches(ps);
  const owners = b.owners();

  it("keeps at most a bounded number of ghosts ready, disposing those that drop out, never one on screen", () => {
    const shown = owners[0];
    const onScreen = b.ghost(shown);
    b.setHidden(shown, true);
    const dropped = b.ghost(owners[1]);
    const own = meshesOf(dropped).filter((m) => m.userData.ownGeometry);
    expect(own.length).toBeGreaterThan(0);
    let disposed = 0;
    for (const m of own) m.geometry.addEventListener("dispose", () => disposed++);
    for (const id of owners.slice(2, 2 + GHOST_CACHE * 2)) b.ghost(id);
    expect(b.ghostsCached()).toBeLessThanOrEqual(GHOST_CACHE + 1);
    expect(disposed).toBe(own.length);
    expect(b.ghost(shown)).toBe(onScreen);
    b.setHidden(shown, false);
  });

  it("keeps a ghost asked for again: the least recently used goes first", () => {
    const keep = owners[owners.length - 1];
    const g = b.ghost(keep);
    for (const id of owners.slice(0, GHOST_CACHE - 1)) {
      b.ghost(id);
      b.ghost(keep);
    }
    expect(b.ghost(keep)).toBe(g);
  });

  it("warms every ghost program with a few samples, not a ghost per piece", () => {
    const samples = meshesOf(b.ghostSamples());
    const have = new Set(samples.map(layoutOf));
    // One small geometry per attribute layout, shared by every sample.
    expect(new Set(samples.map((m) => m.geometry)).size).toBeLessThanOrEqual(16);
    const missing = new Set<string>();
    for (const id of owners) for (const m of meshesOf(b.ghost(id))) if (!have.has(layoutOf(m))) missing.add(`${id}: ${layoutOf(m)}`);
    expect([...missing].slice(0, 10)).toEqual([]);
  });

  it("ghosts foliage fainter than furniture, in the colour its leaves show this season", () => {
    const leafy = owners.find((id) => meshesOf(b.ghost(id)).length && ps.some((p) => p.owner === id && meshesOf(b.prototype(p.key)).some((m) => roleOf(m) === "leaf")));
    expect(leafy).toBeDefined();
    b.setSeason(SUMMER);
    const crown = meshesOf(b.ghost(leafy!)).filter((m) => (m.material as THREE.Material).userData.crownOf && m.name === "ghost");
    expect(crown.length).toBeGreaterThan(0);
    for (const m of crown) expect((m.material as THREE.Material).opacity).toBeCloseTo(FOLIAGE_GHOST_OPACITY);
    const summer = (crown[0].material as THREE.MeshStandardMaterial).color.clone();
    b.setSeason(WINTER);
    expect((crown[0].material as THREE.MeshStandardMaterial).color.equals(summer)).toBe(false);
  });
});

describe("measuring a turned part", () => {
  // A thin blade turned 40° about the vertical and tipped 25°: its axis-aligned box is far larger than the blade.
  const blade = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 0.3), new THREE.MeshStandardMaterial());
  blade.rotation.set(0.44, 0.7, 0);
  blade.position.set(0, 2.2, 0);
  const root = new THREE.Group();
  root.add(blade);
  const piece: Piece = { id: "b", owner: "blade", key: "blade", index: 0, matrix: new THREE.Matrix4().makeTranslation(1.5, 0, 1.5), build: () => root };
  const parts = ownerParts([piece], () => root).get("blade")!;
  const world = new THREE.Group();
  const copy = root.clone();
  copy.applyMatrix4(piece.matrix);
  world.add(copy);
  world.updateMatrixWorld(true);
  const caster = new THREE.Raycaster();
  const exact = (points: THREE.Vector3[]) =>
    points.filter((p) => {
      caster.set(p, ISO);
      return caster.intersectObject(world, true).some((h) => h.distance > 1e-4);
    }).length / points.length;

  it("measures it by itself, as exactly as a ray on its faces, where its box would claim the body", () => {
    let boxOnly = 0;
    for (let x = -2; x <= 2; x += 0.25)
      for (let z = -2; z <= 2; z += 0.25) {
        const points = bodyPoints(x, z);
        expect(coverage(parts, points), `${x}, ${z}`).toBeCloseTo(exact(points), 5);
        if (coverage({ box: parts.box, parts: parts.parts }, points) > 0 && exact(points) === 0) boxOnly++;
      }
    expect(boxOnly).toBeGreaterThan(5);
  });
});
