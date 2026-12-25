import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { SeasonMix } from "../src/protocol";
import { skyOpenings, WALL_T } from "../src/scene/building";
import { SUN, buildSpace, planetLook } from "../src/scene/space";
import { PLANET_SEASONS } from "../src/scene/theme";

const only = (s: keyof SeasonMix): SeasonMix => ({ winter: 0, spring: 0, summer: 0, autumn: 0, [s]: 1 });
const hsl = (c: THREE.Color) => c.getHSL({ h: 0, s: 0, l: 0 });

describe("the planet outside follows the season and the time of day", () => {
  it("is snowed over in winter, green in spring and summer and red and gold in autumn", () => {
    const look = (s: keyof SeasonMix) => planetLook(only(s), 0);
    expect(look("winter").snow).toBe(PLANET_SEASONS.winter.snow);
    for (const s of ["spring", "summer", "autumn"] as const) expect(look("winter").snow).toBeGreaterThan(look(s).snow * 2);
    for (const s of ["spring", "summer"] as const) expect(look(s).land.g).toBeGreaterThan(look(s).land.r * 1.4);
    expect(hsl(look("autumn").land).h).toBeLessThan(0.12);
    expect(look("autumn").land.r).toBeGreaterThan(look("autumn").land.g);
    expect(hsl(look("winter").land).s).toBeLessThan(hsl(look("summer").land).s);
  });

  it("blends the seasons by the server's weights without a jump", () => {
    let worst = 0;
    const pairs = [
      ["winter", "spring"],
      ["spring", "summer"],
      ["summer", "autumn"],
      ["autumn", "winter"],
    ] as const;
    for (const [a, b] of pairs)
      for (let t = 0; t < 1; t += 0.01) {
        const m = (x: number): SeasonMix => ({ winter: 0, spring: 0, summer: 0, autumn: 0, [a]: 1 - x, [b]: x });
        const p = planetLook(m(t), 0);
        const q = planetLook(m(t + 0.01), 0);
        worst = Math.max(worst, Math.abs(p.snow - q.snow), Math.abs(p.land.r - q.land.r), Math.abs(p.land.g - q.land.g), Math.abs(p.landHigh.b - q.landHigh.b));
      }
    expect(worst).toBeLessThan(0.01);
  });

  it("shows its day face at noon and its night face at midnight, turning smoothly, by uniforms only", () => {
    const space = buildSpace(skyOpenings(), WALL_T, false);
    const mats = [] as THREE.ShaderMaterial[];
    space.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (m?.isShaderMaterial) mats.push(m);
    });
    const planet = space.planet.material as THREE.ShaderMaterial;
    const moon = mats.find((m) => m !== planet && m.uniforms.uMoon)!;
    const before = mats.map((m) => [m.version, m.fragmentShader.length, JSON.stringify(m.defines)]);
    const sun = () => (planet.uniforms.uSun.value as THREE.Vector3).clone();
    space.setSky(planetLook(only("summer"), 0));
    expect(sun().dot(SUN)).toBeCloseTo(1, 6);
    space.setSky(planetLook(only("winter"), Math.PI));
    expect(sun().dot(SUN)).toBeLessThan(-0.99);
    expect(planet.uniforms.uSnow.value).toBe(PLANET_SEASONS.winter.snow);
    expect((moon.uniforms.uSun.value as THREE.Vector3).dot(SUN)).toBeCloseTo(1, 6);
    let last = sun();
    let worst = 0;
    for (let k = 1; k <= 1440; k++) {
      space.setSky(planetLook(only("spring"), 2 * Math.PI * (k / 1440 - 0.5)));
      worst = Math.max(worst, sun().distanceTo(last));
      last = sun();
    }
    expect(worst).toBeLessThan(0.01);
    expect(mats.map((m) => [m.version, m.fragmentShader.length, JSON.stringify(m.defines)])).toEqual(before);
  });
});
