import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { house, houseBounds } from "../src/house";
import { SKY_PERIOD } from "../src/layout";
import { WALL_T, buildBuilding, skyOpenings } from "../src/scene/building";
import { ISO } from "../src/scene/camera";
import { BAND, BODIES, METEOR, PLANET_KINDS, SHIP, bandAt, buildSpace, eventLanes, maskGeometry, planetLook, sampleSky, skyAngle, skyAz, skyBand, skyBodies, skyEl, skyEvent, PLANET_AT, SKY_CENTRE, type Opening } from "../src/scene/space";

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

  it("has one window opening per window on the full-height top and left walls, none behind the dance studio's mirror wall", () => {
    // Fifteen: the station's airlock door took the corridor's north window (12.16 to 15.01) on the top wall.
    expect(openings.length).toBe(15);
    expect(openings.filter((o) => o.side === "top" && o.b > 12.16 && o.a < 15.01)).toEqual([]);
    const dans = house.rooms.dans;
    expect(openings.filter((o) => o.side === "top" && o.b > dans.x && o.a < dans.x + dans.w)).toEqual([]);
    expect(house.windows.filter((w) => w.side === "right" && w.b > dans.y && w.a < dans.y + dans.h)).toHaveLength(1);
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
    // At rest it stands across the mullion between the library's west window and the glass wall beside it.
    const library = seeing.find((o) => o.b <= 12)!;
    const glass = seeing.find((o) => o.a >= 13 && o.y0 === 0)!;
    expect(sampleSky(wallPoint(library, library.b - 0.1, 1.8), view).planet).toBe(true);
    expect(sampleSky(wallPoint(glass, glass.a + 0.1, 1.8), view).planet).toBe(true);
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

describe("the sky seen through the window strip", () => {
  const openings = skyOpenings();
  const sky = (space: ReturnType<typeof buildSpace>) => named(space.group, "space.stars")[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  const spans = openings.map((o) => {
    const y = (o.y0 + o.y1) / 2;
    const a = sampleSky(wallPoint(o, o.a, y), view).direction;
    const b = sampleSky(wallPoint(o, o.b, y), view).direction;
    const lo = sampleSky(wallPoint(o, (o.a + o.b) / 2, o.y0), view).direction;
    const hi = sampleSky(wallPoint(o, (o.a + o.b) / 2, o.y1), view).direction;
    return { o, az: [Math.min(skyAz(a), skyAz(b)), Math.max(skyAz(a), skyAz(b))], el: [Math.min(skyEl(lo), skyEl(hi)), Math.max(skyEl(lo), skyEl(hi))] };
  });
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

  it("follows the window strip with a band that sits inside every window", () => {
    const band = skyBand();
    expect(band).toHaveLength(BAND.count);
    for (const o of openings)
      for (const f of [0.1, 0.5, 0.9]) {
        const a = o.a + (o.b - o.a) * f;
        const lo = skyEl(sampleSky(wallPoint(o, a, o.y1), view).direction);
        const hi = skyEl(sampleSky(wallPoint(o, a, o.y0), view).direction);
        const e = bandAt(band, skyAz(sampleSky(wallPoint(o, a, (o.y0 + o.y1) / 2), view).direction));
        expect(e - BAND.half * BODIES.lift).toBeGreaterThan(Math.min(lo, hi));
        expect(e + BAND.half * BODIES.lift).toBeLessThan(Math.max(lo, hi));
        expect(Math.abs(hi - lo)).toBeGreaterThan(BAND.half * 1.6);
      }
  });

  it("always shows a planet or moon and a galaxy in some window, whatever the sky's turn", () => {
    const bodies = skyBodies();
    expect(bodies).toHaveLength(BODIES.count);
    expect(new Set(bodies.filter((b) => !b.galaxy).map((b) => b.kind)).size).toBe(PLANET_KINDS.length);
    let worstPlanets = Infinity;
    let worstGalaxies = Infinity;
    for (let t = 0; t < SKY_PERIOD; t += 0.5) {
      const spin = skyAngle(t, false);
      let planets = 0;
      let galaxies = 0;
      for (const b of bodies) {
        const az = wrap(b.az - spin);
        if (!spans.some((s) => az > s.az[0] && az < s.az[1])) continue;
        if (b.galaxy) galaxies++;
        else planets++;
      }
      worstPlanets = Math.min(worstPlanets, planets);
      worstGalaxies = Math.min(worstGalaxies, galaxies);
    }
    expect(worstPlanets).toBeGreaterThanOrEqual(1);
    expect(worstGalaxies).toBeGreaterThanOrEqual(1);
    for (const s of spans.filter((x) => x.o.b - x.o.a >= 5.5)) {
      let empty = 0;
      for (let t = 0; t < SKY_PERIOD; t += 1) {
        const spin = skyAngle(t, false);
        if (!bodies.some((q) => wrap(q.az - spin) > s.az[0] && wrap(q.az - spin) < s.az[1])) empty++;
      }
      expect(empty / SKY_PERIOD, `${s.o.side} ${s.o.a}`).toBeLessThanOrEqual(0.02);
    }
    expect(bodies.every((b) => Math.abs(b.lift) <= BODIES.lift && b.size <= BODIES.size[1])).toBe(true);
  });

  it("times shooting stars and ships from the clock alone, rarely, and never under reduced motion", () => {
    let meteors = 0;
    let lit = 0;
    for (let t = 0; t < 3600; t += 0.1) {
      const e = skyEvent(METEOR, t, false, 1);
      if (e && e.progress < 0.1 / METEOR.last) meteors++;
      if (e) lit += 0.1;
      expect(skyEvent(METEOR, t, true, 1)).toBeNull();
    }
    expect(meteors).toBeGreaterThanOrEqual(Math.floor(3600 / METEOR.every));
    expect(meteors).toBeLessThanOrEqual(Math.ceil(3600 / METEOR.every));
    expect(lit).toBeLessThan(3600 * 0.02);
    expect(skyEvent(METEOR, 400, false, 1)).toEqual(skyEvent(METEOR, 400, false, 1));
    expect(SHIP.every).toBeGreaterThan(METEOR.every * 2);
    expect(SHIP.last).toBeLessThan(SHIP.every / 4);
  });

  it("puts each event in a window lane and keeps it dark between events", () => {
    const space = buildSpace(openings, WALL_T, false);
    const u = sky(space).material.uniforms;
    const lanes = eventLanes(openings);
    expect(lanes.length).toBeGreaterThanOrEqual(6);
    let checked = 0;
    for (let t = 0; t < 2400; t += 0.5) {
      space.update(t);
      for (const [kind, salt, key] of [[METEOR, 1, "uMeteor"], [SHIP, 7, "uShip"]] as const) {
        const e = skyEvent(kind, t, false, salt);
        const v = u[key].value as THREE.Vector4;
        if (!e) {
          expect(v.w).toBe(0);
          continue;
        }
        const head = new THREE.Vector3(v.x, v.y, v.z);
        expect(head.length()).toBeCloseTo(1, 6);
        const near = Math.min(...lanes.map((l) => l.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -skyAngle(t, false)).angleTo(head)));
        expect(near).toBeLessThanOrEqual(kind.travel / 2 + 1e-6);
        expect(v.w).toBeGreaterThanOrEqual(0);
        expect(v.w).toBeLessThanOrEqual(1.2);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
    const still = buildSpace(openings, WALL_T, true);
    const s = sky(still).material.uniforms;
    for (let t = 0; t < 2400; t += 0.5) {
      still.update(t);
      expect((s.uMeteor.value as THREE.Vector4).w).toBe(0);
      expect((s.uShip.value as THREE.Vector4).w).toBe(0);
    }
  });

  it("tints the sky by the time of day and the season through uniforms only", () => {
    const space = buildSpace(openings, WALL_T, false);
    const m = sky(space).material;
    const before = [m.version, m.fragmentShader];
    space.setSky(planetLook({ winter: 1, spring: 0, summer: 0, autumn: 0 }, 0, undefined, { daylight: 0.2, dusk: 0.7 }));
    expect((m.uniforms.uLight.value as THREE.Vector2).toArray()).toEqual([0.2, 0.7]);
    const winter = (m.uniforms.uNebW.value as THREE.Vector3).clone();
    space.setSky(planetLook({ winter: 0, spring: 0, summer: 0, autumn: 1 }, 0));
    const autumn = m.uniforms.uNebW.value as THREE.Vector3;
    expect(winter.y).toBeGreaterThan(autumn.y);
    expect(autumn.z).toBeGreaterThan(winter.z);
    expect((m.uniforms.uLight.value as THREE.Vector2).toArray()).toEqual([1, 0]);
    expect([m.version, m.fragmentShader]).toEqual(before);
  });

  it("guards every power and exponent in the event shader against NaN outside the event", () => {
    const src = sky(buildSpace(openings, WALL_T, false)).material.fragmentShader;
    expect(src).toMatch(/pow\(max\(1\.0 \+ al/);
    expect(src).toMatch(/exp\(min\(u \+ 2\.9, 0\.0\)/);
  });
});
