import * as THREE from "three";
import { describe as group, expect, it } from "vitest";
import { loadLateItems, pieces, placements } from "../src/items/catalog";
import { buildBuilding } from "../src/scene/building";
import { buildHouseCeilings, doorDress } from "../src/scene/ceilings";
import { buildBatches } from "../src/scene/instancer";
import { viewMaterials, viewMeshes, viewPlans } from "../src/scene/views";
import { STANDOFF } from "../src/scene/theme";
import { DEPTH, MAX_GAP, describe, fightGap, junctionClashes } from "./junctions";

// The house's wall junctions in first person (junctions.ts): the building with its doors at door height and dressed,
// the greenhouse's shell, first person's ceilings, raised walls, lintels, casings and the corridors' wall dress, and the
// house's furniture in its real batches where it meets them. Every junction of the structure is scanned from every
// side for two faces on one plane that look different, or two so close that the depth buffer cannot tell them apart
// from eye height; nothing is excepted.
const STRUCTURE = /^(building|firstperson\.house|views)( >|$)/;
// JUNCTION_ALL=1 scans the furniture against itself too, for an audit.
const SCOPE = process.env.JUNCTION_ALL ? /./ : STRUCTURE;

async function houseScene(): Promise<THREE.Object3D[]> {
  await loadLateItems();
  const building = buildBuilding();
  await building.ready;
  building.setSolid(true);
  building.dressDoors(doorDress);
  const batches = buildBatches(pieces(placements()));
  // The view frames (views.ts), the wall pieces the rooms without a window look out of space through.
  const views = new THREE.Group();
  views.name = "views";
  const mats = viewMaterials();
  for (const p of viewPlans()) views.add(viewMeshes(p, mats));
  return [building.group, buildHouseCeilings(), views, batches.group];
}

group("the house's wall junctions in first person", () => {
  it("meet with no two faces on one plane that look different and none the depth buffer cannot tell apart", async () => {
    const found = describe(junctionClashes(await houseScene(), { structure: (n) => SCOPE.test(n) }));
    if (found.length) console.log(`wall junctions: ${found.length} findings\n${found.join("\n")}`);
    expect(found).toEqual([]);
  }, 120_000);

  it("tells apart by how far a junction can be seen: a wide overlap at full reach, a sliver only close up", () => {
    expect(fightGap(1)).toBeGreaterThan(fightGap(0.01));
    expect(fightGap(1)).toBeCloseTo(DEPTH.steps * (DEPTH.reach * DEPTH.reach) / (DEPTH.near * 2 ** DEPTH.bits), 9);
  });

  it("catches a wall running through a T-junction, a strip too close to the face it is fixed on and lets buried or close-faced ones be", () => {
    const mat = (hex: string, emissive = 0) => new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: emissive });
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.name = name;
      b.position.set(x, y, z);
      return b;
    };
    const opts = { structure: (n: string) => STRUCTURE.test(n) };
    const scan = (...parts: THREE.Object3D[]) => {
      const building = new THREE.Group();
      building.name = "building";
      building.add(...parts);
      return describe(junctionClashes([building], opts));
    };
    // A front wall along x (its face toward +z at z = 0) and a side wall of another finish meeting it in a T.
    const front = () => box("wall", 4, 3, 0.16, 0, 1.5, -0.08, mat("#f3f5f8"));
    const side = (through: boolean) => (through ? box("wall", 0.16, 3, 2.16, 0, 1.5, 1 - 0.08, mat("#f3f5f8", 0.5)) : box("wall", 0.16, 3, 2, 0, 1.5, 1, mat("#f3f5f8", 0.5)));
    // Butted: the side wall stops at the front wall's face.
    expect(scan(front(), side(false))).toEqual([]);
    // Run through to the front wall's far face: its end lies on that face, two finishes on one plane.
    expect(scan(front(), side(true)).some((s) => s.includes("facing (0.00, 0.00, -1.00) gap 0.00 mm"))).toBe(true);
    // A lit strip fixed on the front wall's face, looked at across open room: a millimetre out is too close to tell
    // apart from across the house, STANDOFF out is not.
    const strip = (out: number) => box("glow.strip", 2, 0.04, out, -1, 2.0, out / 2, mat("#8ff", 1));
    expect(scan(front(), strip(0.001)).some((s) => s.includes("glow.strip") && s.includes("gap 1.00 mm"))).toBe(true);
    expect(scan(front(), strip(STANDOFF))).toEqual([]);
    expect(STANDOFF).toBeGreaterThan(MAX_GAP);
    // The same strip in a narrow slot, a wall 0.8 m in front of it: no eye stands far enough out to lose it.
    expect(scan(front(), strip(0.001), box("wall", 4, 3, 0.16, 0, 1.5, 0.88, mat("#f3f5f8")))).toEqual([]);
    // Two finishes on one plane buried inside a third solid are never seen.
    const buried = [box("wall", 1, 1, 0.1, 0, 1, 0, mat("#f3f5f8")), box("wall", 1, 1, 0.1, 0.5, 1, 0, mat("#333333"))];
    expect(scan(...buried).length).toBeGreaterThan(0);
    expect(scan(...buried, box("wall", 3, 2, 0.5, 0, 1, 0, mat("#f3f5f8")))).toEqual([]);
  });
});
