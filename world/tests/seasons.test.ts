import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import { pieces } from "../src/items/catalog";
import { DECOR } from "../src/items/corridor";
import { DECOR as TERRACE } from "../src/items/terrace";
import { blades, blooms, foliage, mat } from "../src/items/kit";
import type { SeasonMix } from "../src/protocol";
import { buildBatches, roleOf, type Batches } from "../src/scene/instancer";
import { bloomIn, groundIn, leafIn, mixMoved, seasonColor } from "../src/scene/seasonal";
import { ITEM, SEASON_PLANTS } from "../src/scene/theme";

const only = (s: keyof SeasonMix): SeasonMix => ({ winter: 0, spring: 0, summer: 0, autumn: 0, [s]: 1 });
const hsl = (c: THREE.Color) => c.getHSL({ h: 0, s: 0, l: 0 });
const LEAF = new THREE.Color(ITEM.leaf);
const BLOOM = new THREE.Color("#f472b6");

let batches: Batches;
beforeAll(() => {
  batches = buildBatches(pieces());
});

function roles(o: THREE.Object3D): Record<string, number> {
  const out: Record<string, number> = {};
  o.traverse((m) => {
    const r = roleOf(m);
    if (r) out[r] = (out[r] ?? 0) + 1;
  });
  return out;
}

describe("plants follow the season", () => {
  it("tags every leaf, flower and moss the plant kit, the garden and the terrace plants make", () => {
    const g = new THREE.Group();
    foliage(g, [0, 0, 0], 0.4, 1);
    blades(g, [0, 0, 0], 0.4, 0.1, 2);
    blooms(g, [0, 0, 0], 0.1, 4, 3, [mat(ITEM.rose)]);
    const r = roles(g);
    expect(r.leaf).toBe(9 + 7);
    expect(r.bloom).toBe(4);
    const garden = roles(DECOR.bahce.build({ w: 1.2, d: 3, h: 1, variant: 0 } as never));
    expect(garden.ground).toBe(1);
    expect(garden.leaf).toBeGreaterThan(20);
    expect(garden.bloom).toBeGreaterThan(5);
    const olive = roles(TERRACE["zeytin agaci"].build({ w: 0.8, d: 0.8, h: 2, variant: 0 } as never));
    expect(olive.leaf).toBe(9);
    const box = roles(TERRACE["cicek kasasi"].build({ w: 1.8, d: 0.4, h: 0.4, variant: 0 } as never));
    expect(box.leaf).toBeGreaterThanOrEqual(9 * 2);
    expect(box.bloom).toBeGreaterThanOrEqual(4);
  });

  it("gives every tagged part of the house its own colour from the start, so a season change rewrites colours and nothing else", () => {
    expect(batches.seasonal()).toBeGreaterThan(200);
    const meshes = batches.group.children as THREE.BatchedMesh[];
    const before = meshes.map((b) => ({ material: (b.material as THREE.Material).version, colors: !!(b as unknown as { _colorsTexture: THREE.DataTexture | null })._colorsTexture, geometry: b.geometry.uuid }));
    const tinted = meshes.filter((_, i) => before[i].colors);
    expect(tinted.length).toBeGreaterThan(0);
    const textures = tinted.map((b) => (b as unknown as { _colorsTexture: THREE.DataTexture })._colorsTexture);
    const versions = textures.map((t) => t.version);
    for (const s of ["winter", "spring", "autumn", "summer"] as const) batches.setSeason(only(s));
    expect(meshes.map((b) => ({ material: (b.material as THREE.Material).version, colors: !!(b as unknown as { _colorsTexture: THREE.DataTexture | null })._colorsTexture, geometry: b.geometry.uuid }))).toEqual(before);
    expect(textures.some((t, i) => t.version > versions[i])).toBe(true);
    expect(batches.group.children.length).toBe(meshes.length);
  });

  it("turns leaves light in spring, deep in summer, red and gold in autumn and cool and sparse in winter", () => {
    const at = (s: keyof SeasonMix, k: number) => seasonColor("leaf", LEAF, k, only(s), new THREE.Color());
    const range = (s: keyof SeasonMix) => Array.from({ length: 200 }, (_, k) => at(s, k));
    const base = hsl(LEAF);
    expect(hsl(at("spring", 3)).l).toBeGreaterThan(base.l);
    expect(hsl(at("summer", 3)).l).toBeLessThan(base.l);
    const autumn = range("autumn");
    const warm = autumn.filter((c) => hsl(c).h < 0.12 && c.r > c.g);
    expect(warm.length / autumn.length).toBeGreaterThan(1 - SEASON_PLANTS.autumnGreen - 0.1);
    const winter = range("winter");
    const twigs = winter.filter((c) => c.getHexString() === new THREE.Color(SEASON_PLANTS.twig).getHexString());
    expect(twigs.length / winter.length).toBeGreaterThan(SEASON_PLANTS.winterBare - 0.1);
    expect(twigs.length / winter.length).toBeLessThan(SEASON_PLANTS.winterBare + 0.1);
    const evergreen = winter.filter((c) => !twigs.includes(c));
    for (const c of evergreen) expect(hsl(c).s).toBeLessThan(base.s);
    expect(hsl(leafIn("winter", LEAF, 999, new THREE.Color())).h).not.toBeCloseTo(base.h, 2);
  });

  it("opens the flowers in spring, keeps some in summer, dries them in autumn and closes them to buds in winter", () => {
    const spring = bloomIn("spring", BLOOM, 1, new THREE.Color());
    expect(hsl(spring).s).toBeGreaterThanOrEqual(hsl(BLOOM).s - 1e-6);
    const summer = Array.from({ length: 100 }, (_, k) => bloomIn("summer", BLOOM, k, new THREE.Color()).getHexString());
    expect(summer.filter((h) => h === BLOOM.getHexString()).length).toBeGreaterThan(10);
    expect(summer.filter((h) => h === new THREE.Color(SEASON_PLANTS.bud).getHexString()).length).toBeGreaterThan(40);
    const autumn = bloomIn("autumn", BLOOM, 1, new THREE.Color());
    expect(hsl(autumn).s).toBeLessThan(hsl(BLOOM).s);
    const winter = bloomIn("winter", BLOOM, 1, new THREE.Color());
    expect(winter.g).toBeGreaterThan(winter.r);
    expect(groundIn("winter", LEAF, new THREE.Color()).getHSL({ h: 0, s: 0, l: 0 }).l).toBeGreaterThan(hsl(LEAF).l);
    expect(groundIn("autumn", LEAF, new THREE.Color()).r).toBeGreaterThan(LEAF.r);
  });

  it("blends the seasons by the server's weights, so the colour moves by a small step for a small step of the mix", () => {
    let worst = 0;
    for (const role of ["leaf", "bloom", "ground"] as const)
      for (let k = 0; k < 60; k++)
        for (const [a, b] of [
          ["winter", "spring"],
          ["spring", "summer"],
          ["summer", "autumn"],
          ["autumn", "winter"],
        ] as const)
          for (let t = 0; t < 1; t += 0.01) {
            const m = (x: number): SeasonMix => ({ winter: 0, spring: 0, summer: 0, autumn: 0, [a]: 1 - x, [b]: x });
            const c0 = seasonColor(role, LEAF, k, m(t), new THREE.Color());
            const c1 = seasonColor(role, LEAF, k, m(t + 0.01), new THREE.Color());
            worst = Math.max(worst, Math.abs(c1.r - c0.r), Math.abs(c1.g - c0.g), Math.abs(c1.b - c0.b));
          }
    expect(worst).toBeLessThan(0.02);
    expect(mixMoved(null, only("summer"))).toBe(true);
    expect(mixMoved(only("summer"), only("summer"))).toBe(false);
    expect(mixMoved(only("summer"), { ...only("summer"), summer: 0.999, autumn: 0.001 })).toBe(true);
  });
});
