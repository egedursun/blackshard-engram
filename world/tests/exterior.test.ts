import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { house, houseBounds } from "../src/house";
import { buildBuilding } from "../src/scene/building";
import { TERRACE_TOP, beaconLevel, buildExterior, dishAngle, ledgeBox, siteBox, siteMargins } from "../src/scene/exterior";

const bounds = houseBounds();
const eps = 1e-6;
const flat = (b: THREE.Box3, box: number[]) => b.min.x < box[2] - eps && b.max.x > box[0] + eps && b.min.z < box[3] - eps && b.max.z > box[1] + eps;

describe("station exterior", () => {
  const ext = buildExterior(false);

  it("keeps a margin of about 5 to 6 percent of the house size on every side", () => {
    const [mx, mz] = siteMargins();
    const w = bounds[2] - bounds[0];
    const d = bounds[3] - bounds[1];
    expect(mx / w).toBeGreaterThanOrEqual(0.05);
    expect(mx / w).toBeLessThanOrEqual(0.06);
    expect(mz / d).toBeGreaterThanOrEqual(0.05);
    expect(mz / d).toBeLessThanOrEqual(0.06);
    expect(mx).toBeCloseTo(3.57, 1);
    expect(mz).toBeCloseTo(3.22, 1);
    const site = siteBox();
    const skin = 0.01;
    for (const p of ext.parts) {
      expect(p.box.min.x).toBeGreaterThanOrEqual(site[0] - skin);
      expect(p.box.max.x).toBeLessThanOrEqual(site[2] + skin);
      expect(p.box.min.z).toBeGreaterThanOrEqual(site[1] - skin);
      expect(p.box.max.z).toBeLessThanOrEqual(site[3] + skin);
    }
  });

  it("never enters the house box, its walls or its windows", () => {
    expect(ext.parts.length).toBeGreaterThan(100);
    const ledge = ledgeBox();
    for (const p of ext.parts) {
      if (p.name === "terrace") {
        expect(p.box.max.y).toBeLessThanOrEqual(TERRACE_TOP + eps);
        continue;
      }
      expect(flat(p.box, bounds), p.name).toBe(false);
      expect(flat(p.box, ledge), p.name).toBe(false);
      for (const w of house.walls) expect(flat(p.box, w.box), p.name).toBe(false);
    }
    const group = new THREE.Box3().setFromObject(ext.group);
    expect(group.max.y).toBeLessThan(3);
  });

  it("stays below the floor on the camera side and behind the far walls elsewhere", () => {
    for (const p of ext.parts) {
      if (p.band === "right" || p.band === "bottom") expect(p.box.max.y, p.name).toBeLessThanOrEqual(0);
      if (p.band === "left") expect(p.box.max.x).toBeLessThanOrEqual(bounds[0]);
      if (p.band === "top") expect(p.box.max.z).toBeLessThanOrEqual(bounds[1]);
    }
  });

  it("has the landscaping pieces and stays cheap", () => {
    const names = new Set(ext.parts.map((p) => p.name));
    for (const n of ["rim", "walk light", "rail", "garden bed", "plant", "solar panel", "landing pad", "pad marking", "mast", "sensor mast", "hatch", "conduit", "dish"]) expect(names, n).toContain(n);
    let meshes = 0;
    ext.group.traverse((o) => {
      if (o instanceof THREE.Mesh) meshes++;
    });
    expect(meshes).toBeLessThanOrEqual(40);
  });

  it("animates the dish and beacons, and stops them under reduced motion", () => {
    expect(dishAngle(12, false)).not.toBe(dishAngle(30, false));
    expect(beaconLevel(0, false)).not.toBeCloseTo(beaconLevel(1.3, false), 3);
    for (const t of [0, 7, 123.4]) {
      expect(dishAngle(t, true)).toBe(0);
      expect(beaconLevel(t, true)).toBe(beaconLevel(0, true));
    }
    const still = buildExterior(true);
    const snapshot = () => [still.dish.rotation.y, ...still.beacons.map((m) => m.emissiveIntensity)];
    still.update(0);
    const a = snapshot();
    still.update(41.7);
    expect(snapshot()).toEqual(a);
    const moving = buildExterior(false);
    moving.update(0);
    const b = [moving.dish.rotation.y, ...moving.beacons.map((m) => m.emissiveIntensity)];
    moving.update(13.3);
    expect([moving.dish.rotation.y, ...moving.beacons.map((m) => m.emissiveIntensity)]).not.toEqual(b);
    const building = buildBuilding({ reducedMotion: true });
    building.update(250, 1, []);
    expect(building.exterior.dish.rotation.y).toBe(0);
  });
});
