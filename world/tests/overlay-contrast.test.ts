import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { kitOf } from "../src/anim/kits";
import { buildLive } from "../src/fx/live";
import { PROP_BUILDS } from "../src/fx/props";
import { placements } from "../src/items/catalog";

const FLOOR = 0.3;

type Std = THREE.MeshStandardMaterial;

function thin(root: THREE.Object3D, skip: Set<THREE.Object3D>, label: string, out: Set<string>): void {
  const walk = (o: THREE.Object3D) => {
    if (skip.has(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material)) {
      const mt = m.material as Std & { isShaderMaterial?: boolean };
      if (!mt.isShaderMaterial && mt.transparent && mt.opacity < FLOOR) out.add(`${label}/${m.name || "mesh"} ${mt.opacity}`);
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
}

describe("animation overlays", () => {
  it("no kit overlay is washed below 30% opacity", () => {
    const out = new Set<string>();
    const seen = new Set<string>();
    for (const p of placements()) {
      if (seen.has(p.kind) || !kitOf(p.kind)?.fx) continue;
      seen.add(p.kind);
      const live = buildLive(p);
      thin(live.root, new Set([live.model, ...live.extras]), p.kind, out);
    }
    expect(seen.size).toBeGreaterThan(20);
    expect([...out]).toEqual([]);
  });

  it("no held or table prop is washed below 30% opacity", () => {
    const out = new Set<string>();
    for (const [kind, build] of Object.entries(PROP_BUILDS)) thin(build(), new Set(), kind, out);
    expect([...out]).toEqual([]);
  });
});
