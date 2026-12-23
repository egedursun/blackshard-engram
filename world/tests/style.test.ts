import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { builtAll } from "./models";

export const ROUND_PARTS = /(^|\.)(orb|planet|moon|globe|plate|bowl|fruit|ball|bulb|lens|bubble|knob|dome|bead|drop|pearl|fx|glow)(\.|$)/;
const BLOB = /^(sph|hemi|ico|cap):/;
const BLOB_TYPES = new Set(["SphereGeometry", "CapsuleGeometry", "IcosahedronGeometry", "DodecahedronGeometry", "OctahedronGeometry"]);
export const MIN_BEVELLED = 0.25;

type Census = { kind: string; meshes: number; bevelled: number; blobs: string[]; foreign: string[] };

function census(): Census[] {
  const byKind = new Map<string, Census>();
  for (const b of builtAll()) {
    const c = byKind.get(b.p.kind) ?? { kind: b.p.kind, meshes: 0, bevelled: 0, blobs: [], foreign: [] };
    for (const root of [b.root, ...b.extras])
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        c.meshes++;
        const g = m.geometry;
        if (g.name.startsWith("bev:")) c.bevelled++;
        if ((BLOB.test(g.name) || BLOB_TYPES.has(g.type)) && !ROUND_PARTS.test(m.name)) c.blobs.push(`${b.p.id}/${m.name || "mesh"}`);
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mt of mats) if (!(mt as THREE.ShaderMaterial).isShaderMaterial && !mt.name.startsWith("[")) c.foreign.push(`${b.p.id}/${m.name || "mesh"}`);
      });
    byKind.set(b.p.kind, c);
  }
  return [...byKind.values()];
}

describe("blocky style", () => {
  const all = census();

  it("covers every item and decor kind", () => {
    expect(all.length).toBeGreaterThan(80);
  });

  it("keeps sphere, capsule and icosahedron blobs to genuinely round parts", () => {
    expect(all.flatMap((c) => c.blobs)).toEqual([]);
  });

  it("builds every kind from the shared bevelled blocks", () => {
    const thin = all.filter((c) => c.bevelled === 0 || c.bevelled / c.meshes < MIN_BEVELLED).map((c) => `${c.kind} ${c.bevelled}/${c.meshes}`);
    expect(thin).toEqual([]);
  });

  it("takes every material from the shared material kit", () => {
    expect([...new Set(all.flatMap((c) => c.foreign))]).toEqual([]);
  });
});
