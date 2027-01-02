import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { loadLateItems, pieces, placements } from "../src/items/catalog";
import { buildBuilding } from "../src/scene/building";
import { buildBatches } from "../src/scene/instancer";
import { ISO } from "../src/scene/camera";
import { loadStation } from "../src/station";
import { COPLANAR, clashes, type Face } from "./coplanar";
import { useStation } from "./station-setup";
import { drawables, type Drawable } from "./scene-faces";

// The z-fighting gate on the scene as the screen builds it, not on the recipes. The house's building (with its deck), the
// house's and the station's pieces in the real instanced batches, the station's loaded layer (its merged floors and
// kerbs after the ghost-wall split, every venue's scene, the door instancers) with its night parts switched on, all
// scanned together: plain meshes, instanced meshes and batched meshes, instance by instance, each face told apart by
// what it looks like on screen (material, vertex colour, glow and instance colour). Two faces that look different
// and overlap on one plane flicker; nothing is excepted.
const TILE = 4;

// The faces of the drawables that touch one floor tile.
function facesIn(list: Drawable[], tile: THREE.Box3): Face[] {
  const out: Face[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const tb = new THREE.Box3();
  let part = 0;
  for (const d of list) {
    if (d.box.max.x < tile.min.x || d.box.min.x > tile.max.x || d.box.max.z < tile.min.z || d.box.min.z > tile.max.z) continue;
    part++;
    const geo = d.mesh.geometry;
    const pos = geo.attributes.position;
    const index = geo.index;
    const col = geo.attributes.color as THREE.BufferAttribute | undefined;
    const glow = geo.attributes.glow as THREE.BufferAttribute | undefined;
    const m = d.mesh.material as THREE.Material;
    const flip = d.matrix.determinant() < 0;
    const tone = JSON.stringify([d.mesh.userData.tints ?? null, d.mesh.userData.season ?? null]);
    for (let t = d.start; t + 2 < d.start + d.count; t += 3) {
      const at = (k: number) => (index ? index.getX(t + k) : t + k);
      a.fromBufferAttribute(pos, at(0)).applyMatrix4(d.matrix);
      b.fromBufferAttribute(pos, at(1)).applyMatrix4(d.matrix);
      c.fromBufferAttribute(pos, at(2)).applyMatrix4(d.matrix);
      tb.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
      if (tb.max.x < tile.min.x || tb.min.x > tile.max.x || tb.max.z < tile.min.z || tb.min.z > tile.max.z || tb.max.y < tile.min.y || tb.min.y > tile.max.y) continue;
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
      const len = n.length();
      if (len < 1e-10) continue;
      n.divideScalar(len);
      if (flip) n.negate();
      if (m.side === THREE.BackSide) n.negate();
      const both = m.side === THREE.DoubleSide;
      if (!both && n.y < COPLANAR.down) continue;
      // The screen's camera always looks along ISO; a one-sided face turned away from it is culled and never drawn.
      if (!both && n.dot(ISO) <= 1e-3) continue;
      const vc = col ? [col.getX(at(0)), col.getY(at(0)), col.getZ(at(0))].map((v) => v.toFixed(3)).join(",") : "";
      const gl = glow ? glow.getX(at(0)).toFixed(2) : "";
      out.push({ mesh: d.name, part, material: m, look: `${m.uuid}|${tone}|${vc}|${gl}|${d.colour}`, n, d: n.dot(a), pts: [a.clone(), b.clone(), c.clone()], both });
    }
  }
  return out;
}

function sweep(list: Drawable[], area: THREE.Box3): string[] {
  const found = new Map<string, string>();
  for (let x = Math.floor(area.min.x / TILE) * TILE; x < area.max.x; x += TILE)
    for (let z = Math.floor(area.min.z / TILE) * TILE; z < area.max.z; z += TILE) {
      const tile = new THREE.Box3(new THREE.Vector3(x, -1, z), new THREE.Vector3(x + TILE, 50, z + TILE));
      for (const c of clashes(facesIn(list, tile))) {
        const strip = (s: string) => s.replace(/#\d+$/, "#");
        const key = `${strip(c.a)}|${strip(c.b)}`;
        if (!found.has(key)) found.set(key, `${c.a} | ${c.b} at (${c.at.x.toFixed(2)}, ${c.at.y.toFixed(3)}, ${c.at.z.toFixed(2)}) facing (${c.n.x.toFixed(2)}, ${c.n.y.toFixed(2)}, ${c.n.z.toFixed(2)}) ${(c.area * 1e4).toFixed(1)} cm² gap ${(c.gap * 1e3).toFixed(2)} mm`);
      }
    }
  return [...found.values()].sort();
}

describe("z-fighting in the scene as the screen builds it", () => {
  useStation();

  it("finds no two overlapping faces on one plane anywhere in the house or the station, by day or by night", async () => {
    await loadLateItems();
    const layer = loadStation();
    layer.setNight(1);
    const batches = buildBatches([...pieces(placements()), ...layer.pieces]);
    // The building carries the house's outer deck (its exterior) itself.
    const roots = [layer.group, batches.group, buildBuilding().group];
    const list = drawables(roots);
    expect(list.some((d) => (d.mesh as unknown as THREE.BatchedMesh).isBatchedMesh)).toBe(true);
    const area = new THREE.Box3();
    for (const d of list) if (d.box.max.y < 30 && Number.isFinite(d.box.min.x)) area.union(d.box);
    area.intersect(new THREE.Box3(new THREE.Vector3(-60, -5, -60), new THREE.Vector3(90, 50, 90)));
    expect(sweep(list, area)).toEqual([]);
  }, 1_800_000);

  it("catches a piece in the batches lying flush with a night light pool, the case the recipe gate missed", () => {
    const batch = buildBatches([{ id: "plate", owner: "plate", key: "plate", index: 0, matrix: new THREE.Matrix4(), build: () => {
      const g = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.03, 0.4), new THREE.MeshStandardMaterial({ color: "#333333" }));
      plate.position.y = 0.015;
      g.add(plate);
      return g;
    } }]);
    const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffe6b8", transparent: true, opacity: 0.6 }), 1);
    pool.name = "pool";
    pool.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0.03, 0));
    const list = drawables([batch.group, pool]);
    const found = sweep(list, new THREE.Box3(new THREE.Vector3(-2, -1, -2), new THREE.Vector3(2, 1, 2)));
    expect(found.length).toBe(1);
    pool.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0.026, 0));
    expect(sweep(drawables([batch.group, pool]), new THREE.Box3(new THREE.Vector3(-2, -1, -2), new THREE.Vector3(2, 1, 2)))).toEqual([]);
  });
});

