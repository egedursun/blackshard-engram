import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { houseBounds } from "../src/house";
import { SKY_PERIOD } from "../src/layout";
import { WALL_T, buildBuilding, skyOpenings } from "../src/scene/building";
import { ISO } from "../src/scene/camera";
import { PLANET_AT, SKY_CENTRE, buildSpace, maskGeometry, sampleSky, skyAngle, type Opening } from "../src/scene/space";

const named = (root: THREE.Object3D, name: string) => {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o.name === name) out.push(o);
  });
  return out;
};

const view = ISO.clone().negate();
const bounds = houseBounds();

function wallPoint(o: Opening, a: number, y: number): THREE.Vector3 {
  return o.side === "top" ? new THREE.Vector3(a, y, bounds[1]) : new THREE.Vector3(bounds[0], y, a);
}

function seesPlanet(o: Opening, angle = 0): boolean {
  for (let a = o.a + 0.05; a < o.b; a += 0.1) for (let y = o.y0 + 0.05; y < o.y1; y += 0.1) if (sampleSky(wallPoint(o, a, y), view, angle).planet) return true;
  return false;
}

describe("space environment", () => {
  const openings = skyOpenings();

  it("has one window opening per window on the full-height top and left walls", () => {
    expect(openings.length).toBe(10);
    for (const o of openings) expect(["top", "left"]).toContain(o.side);
    expect(openings.filter((o) => o.y0 === 0)).toHaveLength(1);
  });

  it("builds exactly one planet whatever the window count", () => {
    for (const list of [[], openings.slice(0, 1), openings, [...openings, ...openings]]) {
      const space = buildSpace(list, WALL_T, false);
      expect(named(space.group, "space.planet")).toHaveLength(1);
      expect(named(space.group, "space.stars")).toHaveLength(1);
      expect(named(space.group, "space.moon")).toHaveLength(1);
    }
    const building = buildBuilding();
    expect(named(building.group, "space.planet")).toHaveLength(1);
    expect(named(building.group, "space")).toHaveLength(1);
  });

  it("is one shared environment seen through one window mask", () => {
    const building = buildBuilding();
    const skies = named(building.group, "space.sky");
    expect(skies).toHaveLength(1);
    for (const n of ["space.planet", "space.stars", "space.moon", "space.atmosphere"]) expect(named(building.group, n)[0].parent).toBe(skies[0]);
    const masks = named(building.group, "space.windows") as THREE.Mesh[];
    expect(masks).toHaveLength(1);
    expect(masks[0].geometry.getAttribute("position").count).toBe(openings.length * 6);
    expect(maskGeometry(openings.slice(0, 2), WALL_T).getAttribute("position").count).toBe(12);
    const shaders = new Set<THREE.Material>();
    building.group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial) shaders.add(o.material);
    });
    expect(shaders.size).toBe(4);
    let rendersOutsideMask = 0;
    skies[0].traverse((o) => {
      if (o instanceof THREE.Mesh && (o.material.stencilFunc !== THREE.EqualStencilFunc || !o.material.stencilWrite)) rendersOutsideMask++;
    });
    expect(rendersOutsideMask).toBe(0);
    expect(skies[0].position.distanceTo(SKY_CENTRE)).toBeLessThan(1e-9);
  });

  it("turns once per SKY_PERIOD and stops under reduced motion", () => {
    expect(SKY_PERIOD).toBeGreaterThanOrEqual(600);
    expect(SKY_PERIOD).toBeLessThanOrEqual(1200);
    expect(skyAngle(SKY_PERIOD / 4, false)).toBeCloseTo(-Math.PI / 2, 9);
    expect(Math.abs(Math.sin(skyAngle(SKY_PERIOD, false)))).toBeLessThan(1e-9);
    for (const t of [0, 10, SKY_PERIOD / 3, 5000]) expect(skyAngle(t, true)).toBe(0);
    const moving = buildSpace(openings, WALL_T, false);
    moving.update(SKY_PERIOD / 4);
    expect(moving.sky.rotation.y).toBeCloseTo(-Math.PI / 2, 9);
    const still = buildSpace(openings, WALL_T, true);
    for (const t of [0, 60, 600]) {
      still.update(t);
      expect(still.sky.rotation.y).toBe(0);
    }
    const building = buildBuilding({ reducedMotion: true });
    building.update(300, 1, []);
    expect(named(building.group, "space.sky")[0].rotation.y).toBe(0);
  });

  it("maps every window into one continuous sky", () => {
    for (const side of ["top", "left"] as const) {
      const lo = side === "top" ? bounds[0] : bounds[1];
      const hi = side === "top" ? bounds[2] : bounds[3];
      const dirs: THREE.Vector3[] = [];
      for (let a = lo; a <= hi; a += 0.25) dirs.push(sampleSky(wallPoint({ side, a: 0, b: 0, y0: 0, y1: 0 }, a, 1.8), view).direction);
      const steps = dirs.slice(1).map((d, k) => d.angleTo(dirs[k]));
      expect(Math.max(...steps)).toBeLessThan(0.02);
      expect(Math.min(...steps)).toBeGreaterThan(0.001);
      expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(2);
    }
    const sorted = openings.filter((o) => o.side === "top").sort((p, q) => p.a - q.a);
    for (let k = 1; k < sorted.length; k++) {
      const end = sampleSky(wallPoint(sorted[k - 1], sorted[k - 1].b, 1.8), view).direction;
      const start = sampleSky(wallPoint(sorted[k], sorted[k].a, 1.8), view).direction;
      const across = sampleSky(wallPoint(sorted[k], (sorted[k - 1].b + sorted[k].a) / 2, 1.8), view).direction;
      expect(end.angleTo(across) + across.angleTo(start)).toBeCloseTo(end.angleTo(start), 4);
    }
    const top = sampleSky(wallPoint(openings.find((o) => o.side === "top")!, 20, 1.8), view).direction;
    const left = sampleSky(wallPoint(openings.find((o) => o.side === "left")!, 16, 1.8), view).direction;
    expect(-top.z).toBeGreaterThan(-top.x);
    expect(-left.x).toBeGreaterThan(-left.z);
  });

  it("shows the planet only through windows that face it, across neighbouring panes", () => {
    const seeing = openings.filter((o) => seesPlanet(o));
    expect(seeing.length).toBeGreaterThanOrEqual(2);
    const toward = PLANET_AT.clone().sub(SKY_CENTRE);
    const facing = toward.dot(new THREE.Vector3(0, 0, -1)) > toward.dot(new THREE.Vector3(-1, 0, 0)) ? "top" : "left";
    for (const o of seeing) expect(o.side).toBe(facing);
    const sorted = openings.filter((o) => o.side === facing).sort((p, q) => p.a - q.a);
    const idx = seeing.map((o) => sorted.indexOf(o)).sort((p, q) => p - q);
    for (let k = 1; k < idx.length; k++) expect(idx[k] - idx[k - 1]).toBe(1);
    const corridor = seeing.find((o) => o.a < 13)!;
    const komuta = seeing.find((o) => o.a > 16)!;
    expect(sampleSky(wallPoint(corridor, corridor.b - 0.1, 1.8), view).planet).toBe(true);
    expect(sampleSky(wallPoint(komuta, komuta.a + 0.1, 1.8), view).planet).toBe(true);
    expect(openings.filter((o) => seesPlanet(o, Math.PI))).toHaveLength(0);
  });

  it("is built in code with no binary or loaded assets", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    for (const f of ["space.ts", "exterior.ts"]) {
      const src = readFileSync(join(here, "..", "src", "scene", f), "utf8");
      expect(src).not.toMatch(/TextureLoader|GLTFLoader|new Image|fetch\(|\.(png|jpe?g|webp|hdr|exr|ktx2|glb|gltf)\b/);
    }
  });
});
