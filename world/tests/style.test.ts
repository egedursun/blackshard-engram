import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FACET, ROUND_SMALL, ROUND_SMALL_MAX, TURNED } from "../src/items/blocky-rules";
import { BLOB, BLOB_TYPES, MIN_BEVELLED } from "./blocky";
import { builtAll } from "./models";
import { KITS as CHORE_KITS } from "../src/anim/kits/chores";
import { copiesOf } from "../src/anim/spots";
import { buildProp } from "../src/fx/props";
import { FLOOR_PROPS } from "../src/fx/props/chores/floor";
import { KITCHEN_PROPS } from "../src/fx/props/chores/kitchen";
import { LINEN_PROPS } from "../src/fx/props/chores/linen";
import { buildLive } from "../src/fx/live";
import { ITEMS as CHORE_ITEMS } from "../src/items/chores";
import { NEGLECT_GEO } from "../src/scene/neglect";
import { useStation } from "./station-setup";

// Station items (the café tables and its WC) are checked like the house's.
useStation();

const token = (parts: string[]) => new RegExp(`(^|\\.)(${parts.join("|")})s?(\\.|$)`);
export const ROUND_PARTS = token(ROUND_SMALL.map((r) => r.part));
const LARGE_PARTS = token(ROUND_SMALL.filter((r) => r.large).map((r) => r.part));
const TAU = Math.PI * 2;

type Census = { kind: string; meshes: number; bevelled: number; blobs: string[]; foreign: string[]; smooth: string[]; arches: string[]; large: string[] };

function facetsPerTurn(g: THREE.BufferGeometry): number {
  const p = (g as THREE.BufferGeometry & { parameters?: Record<string, number> }).parameters;
  if (!p) return 0;
  const per = (seg: number | undefined, arc: number | undefined) => (seg === undefined ? 0 : Math.round((seg * TAU) / Math.min(TAU, Math.abs(arc ?? TAU))));
  if (g.type === "CylinderGeometry" || g.type === "ConeGeometry") return per(p.radialSegments, p.thetaLength);
  if (g.type === "CircleGeometry") return per(p.segments, p.thetaLength);
  if (g.type === "RingGeometry") return per(p.thetaSegments, p.thetaLength);
  if (g.type === "LatheGeometry") return per(p.segments, p.phiLength);
  if (g.type === "TubeGeometry") return p.radialSegments ?? 0;
  if (g.type === "SphereGeometry" || g.type === "TorusGeometry" || g.type === "CapsuleGeometry") return Infinity;
  return 0;
}

function span(m: THREE.Mesh): number {
  m.geometry.computeBoundingBox();
  const s = m.geometry.boundingBox!.getSize(new THREE.Vector3()).multiply(m.getWorldScale(new THREE.Vector3()));
  return Math.max(s.x, s.z, s.y);
}

function arched(m: THREE.Mesh): boolean {
  const g = m.geometry;
  const tor = /^tor:[^:]+:[^:]+:[^:]+:([^:]+)$/.exec(g.name);
  if (tor) return Number(tor[1]) < TAU - 1e-3;
  const p = (g as THREE.BufferGeometry & { parameters?: Record<string, number> }).parameters;
  const arc = g.type === "CylinderGeometry" ? p?.thetaLength : g.type === "LatheGeometry" ? p?.phiLength : undefined;
  if (arc === undefined || arc >= TAU - 1e-3) return false;
  const axis = new THREE.Vector3(0, 1, 0).transformDirection(m.matrixWorld);
  return Math.abs(axis.y) < 0.5;
}

function census(): Census[] {
  const byKind = new Map<string, Census>();
  for (const b of builtAll()) {
    const c = byKind.get(b.p.kind) ?? { kind: b.p.kind, meshes: 0, bevelled: 0, blobs: [], foreign: [], smooth: [], arches: [], large: [] };
    for (const root of [b.root, ...b.extras])
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        c.meshes++;
        const g = m.geometry;
        if (g.name.startsWith("bev:")) c.bevelled++;
        const where = `${b.p.id}/${m.name || "mesh"}`;
        const blob = BLOB.test(g.name) || BLOB_TYPES.has(g.type);
        if (blob && !ROUND_PARTS.test(m.name)) c.blobs.push(where);
        if (blob && !LARGE_PARTS.test(m.name) && span(m) > ROUND_SMALL_MAX) c.large.push(`${where} ${span(m).toFixed(2)} m`);
        const turn = facetsPerTurn(g);
        if (turn > FACET.sides && !TURNED.some((x) => g.name.startsWith(x.prefix))) c.smooth.push(`${where} ${turn} facets a turn`);
        if (arched(m) && !ROUND_PARTS.test(m.name)) c.arches.push(where);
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

  it("cuts every round part to eight facets a turn at most", () => {
    expect(all.flatMap((c) => c.smooth)).toEqual([]);
  });

  it("builds no arch: no part ring, vault or half dome stands up in any item", () => {
    expect(all.flatMap((c) => c.arches)).toEqual([]);
  });

  it("keeps round parts small unless they are a planet or a moon", () => {
    expect(all.flatMap((c) => c.large)).toEqual([]);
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
