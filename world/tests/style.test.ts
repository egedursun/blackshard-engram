import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FACET, ROUND_SMALL, ROUND_SMALL_MAX } from "../src/items/blocky-rules";
import { builtAll } from "./models";

const token = (parts: string[]) => new RegExp(`(^|\\.)(${parts.join("|")})s?(\\.|$)`);
export const ROUND_PARTS = token(ROUND_SMALL.map((r) => r.part));
const LARGE_PARTS = token(ROUND_SMALL.filter((r) => r.large).map((r) => r.part));
const TAU = Math.PI * 2;
const BLOB = /^(sph|hemi|ico|cap):/;
const BLOB_TYPES = new Set(["SphereGeometry", "CapsuleGeometry", "IcosahedronGeometry", "DodecahedronGeometry", "OctahedronGeometry"]);
export const MIN_BEVELLED = 0.25;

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
        if (turn > FACET.sides) c.smooth.push(`${where} ${turn} facets a turn`);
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
