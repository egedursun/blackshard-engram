import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { builtAll } from "./models";
import { KITS as CHORE_KITS } from "../src/anim/kits/chores";
import { copiesOf } from "../src/anim/spots";
import { buildProp } from "../src/fx/props";
import { FLOOR_PROPS } from "../src/fx/props/chores/floor";
import { KITCHEN_PROPS } from "../src/fx/props/chores/kitchen";
import { LINEN_PROPS } from "../src/fx/props/chores/linen";
import { buildLive } from "../src/fx/live";
import { ITEMS as CHORE_ITEMS } from "../src/items/chores";
import { FACET } from "../src/items/kit";
import { NEGLECT_GEO } from "../src/scene/neglect";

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

const BLOCKY = /^(box|bev|pl|facet):/;
const BLOCK_TYPES = new Set(["BoxGeometry", "PlaneGeometry"]);

function roundGeo(g: THREE.BufferGeometry, label: string): string[] {
  if (!BLOCKY.test(g.name) && !BLOCK_TYPES.has(g.type)) return [label];
  if (!g.name.startsWith("facet:")) return [];
  const out: string[] = [];
  if (Number(g.name.split(":")[1]) > FACET.sides) out.push(`${label} has more than ${FACET.sides} sides`);
  const n = g.getAttribute("normal");
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(n, i);
  const flat = !g.index && !!n && Array.from({ length: n.count / 3 }, (_, t) => t * 3).every((i) => at(i).distanceTo(at(i + 1)) < 1e-4 && at(i).distanceTo(at(i + 2)) < 1e-4);
  if (!flat) out.push(`${label} is not flat shaded`);
  return out;
}

function roundIn(root: THREE.Object3D, where: string): string[] {
  const out: string[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) out.push(...roundGeo(m.geometry, `${where}/${m.name || "mesh"} ${m.geometry.name || m.geometry.type}`));
  });
  return out;
}

describe("chores are blocky, with no round-part exceptions", () => {
  it("builds every chore item, held prop and move overlay from blocks and flat-shaded facets of at most eight sides", () => {
    const found: string[] = [];
    for (const b of builtAll()) if (b.p.kind in CHORE_ITEMS) for (const root of [b.root, ...b.extras]) found.push(...roundIn(root, b.p.id));
    for (const kind of Object.keys({ ...FLOOR_PROPS, ...KITCHEN_PROPS, ...LINEN_PROPS })) found.push(...roundIn(buildProp(kind), kind));
    for (const kit of CHORE_KITS) {
      if (!kit.fx) continue;
      for (const s of copiesOf(kit.kind)) {
        const live = buildLive(s.place);
        kit.fx(live);
        found.push(...roundIn(live.overlay, `${s.id} overlay`));
      }
    }
    expect(found).toEqual([]);
  });

  it("builds every neglect piece from blocks, planes and flat-shaded facets of at most eight sides", () => {
    const geos = Object.entries(NEGLECT_GEO).flatMap(([k, g]) => (Array.isArray(g) ? g.map((x, i) => [`${k}.${i}`, x] as const) : [[k, g] as const]));
    expect(geos.flatMap(([k, g]) => roundGeo(g, `neglect ${k} ${g.name || g.type}`))).toEqual([]);
  });
});
