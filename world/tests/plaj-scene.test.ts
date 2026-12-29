import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Box } from "../src/house";
import { soundById } from "../src/sfx/catalogue";
import { station } from "../src/station/layout";
import { PLAJ_CONTACT as C } from "../src/station/plaj/contact";
import { buildPlaj, PLAJ_AMBIENCE } from "../src/station/plaj/scene";
import { buildStationScene, HOLES } from "../src/station/scene";
import { useStation } from "./station-setup";

useStation();

type Feature = { kind: string; name: string; box: Box; venue?: string };
const features = (station as unknown as { features: Feature[] }).features.filter((f) => f.venue === "plaj");
const feature = (name: string) => features.find((f) => f.name === name)!.box;
const venue = station.venues.find((v) => v.id === "plaj")!;
const inside = (x: number, z: number, b: Box, m = 0) => x > b[0] + m && x < b[2] - m && z > b[1] + m && z < b[3] - m;

function meshes(g: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

describe("the beach scene", () => {
  it("is open: the venue is no longer a shell to come, its pool and lagoon are holes in the station deck", () => {
    expect(venue.pending).toBe(false);
    expect(venue.soon).toEqual([]);
    expect(HOLES.length).toBe(2);
    for (const h of HOLES) expect(h[0] >= venue.box[0] && h[2] <= venue.box[2] && h[1] >= venue.box[1] && h[3] <= venue.box[3]).toBe(true);
  });

  it("draws no station floor over the pool or the lagoon: the deck and the ground stop at each hole's edge", () => {
    const g = buildStationScene().group;
    g.updateMatrixWorld(true);
    const bad: string[] = [];
    const p = new THREE.Vector3();
    for (const m of meshes(g)) {
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 3) {
        const c = [0, 1, 2].map((k) => p.fromBufferAttribute(pos, i + k).applyMatrix4(m.matrixWorld).clone());
        const cx = (c[0].x + c[1].x + c[2].x) / 3;
        const cz = (c[0].z + c[1].z + c[2].z) / 3;
        const cy = (c[0].y + c[1].y + c[2].y) / 3;
        for (const h of HOLES) if (inside(cx, cz, h, 0.01) && cy > -2.4) bad.push(`${m.name} at ${cx.toFixed(2)}, ${cy.toFixed(3)}, ${cz.toFixed(2)}`);
        if (bad.length > 4) break;
      }
    }
    expect(bad).toEqual([]);
  });

  it("puts the water at the contact table's levels, over a pool floor and a lagoon floor at theirs", () => {
    const g = buildPlaj(venue).group;
    const water = g.getObjectByName("plaj.water") as THREE.Mesh;
    const ys = new Set<string>();
    const pos = water.geometry.attributes.position;
    const pool = feature("plaj havuzu");
    const lagoon = feature("plaj lagunu");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = pos.getY(i);
      ys.add(y.toFixed(3));
      const inPool = x >= pool[0] - 1e-4 && x <= pool[2] + 1e-4 && z >= pool[1] - 1e-4 && z <= pool[3] + 1e-4;
      const inLagoon = x >= lagoon[0] - 1e-4 && x <= lagoon[2] + 1e-4 && z >= lagoon[1] - 1e-4 && z <= lagoon[3] + 1e-4;
      expect(inPool || inLagoon, `${x}, ${y}, ${z}`).toBe(true);
      expect(y).toBeCloseTo(inPool ? C.pool.water : C.lagoon.water, 6);
    }
    expect([...ys].sort()).toEqual([C.pool.water.toFixed(3), C.lagoon.water.toFixed(3)].sort());
    // The pool's floor and the lagoon's sand floor are the highest surfaces at the middle of each.
    const ray = new THREE.Raycaster();
    const solid = meshes(g).filter((m) => m.name.startsWith("plaj.") && !["plaj.water", "plaj.caustic", "plaj.sky"].includes(m.name));
    g.updateMatrixWorld(true);
    const hit = (x: number, z: number) => {
      ray.set(new THREE.Vector3(x, 0.5, z), new THREE.Vector3(0, -1, 0));
      return ray.intersectObjects(solid, false)[0]?.point.y ?? null;
    };
    expect(hit((pool[0] + pool[2]) / 2, (pool[1] + 0.625 + pool[1] + 0.625) / 2)).toBeCloseTo(C.pool.floor + 0.004, 3);
    expect(hit((lagoon[0] + lagoon[2]) / 2 - 1, (lagoon[1] + lagoon[3]) / 2 + 3)).toBeCloseTo(C.lagoon.floor, 2);
  });

  it("follows the World clock on the horizon: day, a warm sunset in the evening and stars at night", () => {
    const p = buildPlaj(venue);
    const sky = p.group.getObjectByName("plaj.sky") as THREE.Mesh;
    expect(sky.userData.noSeeThrough).toBe(true);
    const m = sky.material as THREE.ShaderMaterial;
    const others = meshes(p.group).filter((q) => q !== sky);
    expect(others.some((q) => q.material === m), "the sky's material is its own").toBe(false);
    const mix = { winter: 0, spring: 0, summer: 1, autumn: 0 };
    p.sky!({ mix, daylight: 1, dusk: 0, turn: 0.1 });
    expect([m.uniforms.daylight.value, m.uniforms.glow.value]).toEqual([1, 0]);
    p.sky!({ mix, daylight: 0.45, dusk: 0.95, turn: 2.1 });
    expect(m.uniforms.glow.value).toBeGreaterThan(0.8);
    expect(m.uniforms.evening.value).toBe(1);
    p.sky!({ mix, daylight: 0, dusk: 0, turn: 3.0 });
    expect([m.uniforms.daylight.value, m.uniforms.glow.value]).toEqual([0, 0]);
  });

  it("costs six draws: its static parts merged per material class, one water, one caustic, one sky", () => {
    const g = buildPlaj(venue).group;
    const list = meshes(g);
    expect(list.length).toBeLessThanOrEqual(6);
    expect(list.map((m) => m.name).sort()).toEqual(["plaj.caustic", "plaj.lit", "plaj.matte", "plaj.metal", "plaj.sky", "plaj.water"]);
  });

  it("plays the house's pool lapping along the pool and on the lagoon", () => {
    expect(soundById(PLAJ_AMBIENCE.sound)).not.toBeNull();
  });
});
