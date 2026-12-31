import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { kitOf } from "../src/anim/kits";
import { buildLive } from "../src/fx/live";
import { PROP_BUILDS } from "../src/fx/props";
import { placements } from "../src/items/catalog";

// A kit overlay is something the eye must read (a glow, a stream, a beam, a hologram, a sheet), so it is at least 30%
// opaque and never washes out.
const FLOOR = 0.3;

// Atmosphere is a different category: steam, sauna löyly, smoke and mist are many faint puffs that overlap into a soft
// haze, and each puff at 30% would draw as a hard-edged box over the body (the spa's 28 Dec capture fix). A mesh is
// atmosphere only when its kit flags it (`userData.atmosphere`), never by its name. Each puff is still visible, at least
// this opaque, and the haze must still let the body show through: tests/spa-sight.test.ts holds the steam room to at
// least half the light reaching the sitter's head.
const ATMOSPHERE_FLOOR = 0.06;

type Std = THREE.MeshStandardMaterial;

function thin(root: THREE.Object3D, skip: Set<THREE.Object3D>, label: string, out: Set<string>, haze?: Set<string>): void {
  const walk = (o: THREE.Object3D) => {
    if (skip.has(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material)) {
      const mt = m.material as Std & { isShaderMaterial?: boolean };
      const name = `${label}/${m.name || "mesh"}`;
      if (m.userData.atmosphere === true) {
        haze?.add(name);
        if (!mt.transparent || mt.opacity < ATMOSPHERE_FLOOR) out.add(`${name} ${mt.opacity} (atmosphere)`);
      } else if (!mt.isShaderMaterial && mt.transparent && mt.opacity < FLOOR) out.add(`${name} ${mt.opacity}`);
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
}

describe("animation overlays", () => {
  it("no kit overlay is washed below 30% opacity", () => {
    const out = new Set<string>();
    const seen = new Set<string>();
    const haze = new Set<string>();
    for (const p of placements()) {
      if (seen.has(p.kind) || !kitOf(p.kind)?.fx) continue;
      seen.add(p.kind);
      const live = buildLive(p);
      thin(live.root, new Set([live.model, ...live.extras]), p.kind, out, haze);
    }
    expect(seen.size).toBeGreaterThan(20);
    expect([...out]).toEqual([]);
    // The atmosphere there is today, each flagged by its kit: a new haze joins this list on purpose.
    expect([...haze].sort()).toEqual(["sauna/fx.sauna.puff", "steam_room/fx.steam.puff"]);
  });

  it("no held or table prop is washed below 30% opacity", () => {
    const out = new Set<string>();
    for (const [kind, build] of Object.entries(PROP_BUILDS)) thin(build(), new Set(), kind, out);
    expect([...out]).toEqual([]);
  });
});
