import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Box } from "../src/house";
import { extrasOf, pieces as piecesOf, placed, placedExtra } from "../src/items/catalog";
import { ISO, SCREEN_RIGHT, SCREEN_UP } from "../src/scene/camera";
import { buildBatches, materialClass } from "../src/scene/instancer";
import { bodyPoints, nonSolid } from "../src/scene/occlusion";
import { loadStation } from "../src/station";
import { station } from "../src/station/layout";
import { NO_SEE_THROUGH, SEE, seeKeep, seeThrough, seeThroughAll, seesThrough } from "../src/station/seethrough";
import { useStation } from "./station-setup";

// The see-through gate: wherever the engram stands in a venue, on a road or in the airlock, every station surface
// between it and the camera is cut to a screen-door. Rays from points on the engram's body run toward the camera; every
// surface they meet must carry the cut (wired exactly as the screen wires it) and lie inside the cut's window.
const STEP = 1.2;
const CLEAR = 0.25;

type Tri = { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; name: string; material: THREE.Material; exempt: boolean };

function trianglesOf(roots: THREE.Object3D[], drawn: (m: THREE.Material) => THREE.Material): Tri[] {
  const out: Tri[] = [];
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || nonSolid(mesh.name.split(":").pop() ?? "")) return;
      for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (!p.visible) return;
      let exempt = false;
      for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (p.userData[NO_SEE_THROUGH]) exempt = true;
      const material = drawn(Array.isArray(mesh.material) ? mesh.material[0] : mesh.material);
      if (!material.visible || material.colorWrite === false || (material.transparent && material.opacity <= 0)) return;
      const pos = mesh.geometry.attributes.position;
      const index = mesh.geometry.index;
      const n = index ? index.count : pos.count;
      const inst = mesh as THREE.InstancedMesh;
      const mats: THREE.Matrix4[] = [];
      if (inst.isInstancedMesh) {
        const mi = new THREE.Matrix4();
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, mi);
          mats.push(mesh.matrixWorld.clone().multiply(mi));
        }
      } else mats.push(mesh.matrixWorld);
      for (const m of mats)
        for (let t = 0; t + 2 < n; t += 3) {
          const at = (k: number) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(t + k) : t + k).applyMatrix4(m);
          out.push({ a: at(0), b: at(1), c: at(2), name: mesh.name, material, exempt });
        }
    });
  }
  return out;
}

// Every ray runs along ISO, so triangles are bucketed by where they fall on the screen plane.
class ScreenGrid {
  private cells = new Map<string, Tri[]>();
  constructor(
    tris: Tri[],
    private size = 0.5,
  ) {
    for (const t of tris) {
      const xs = [t.a, t.b, t.c].map((p) => p.dot(SCREEN_RIGHT));
      const ys = [t.a, t.b, t.c].map((p) => p.dot(SCREEN_UP));
      for (let i = Math.floor(Math.min(...xs) / size); i <= Math.floor(Math.max(...xs) / size); i++)
        for (let j = Math.floor(Math.min(...ys) / size); j <= Math.floor(Math.max(...ys) / size); j++) {
          const k = `${i}:${j}`;
          const l = this.cells.get(k);
          if (l) l.push(t);
          else this.cells.set(k, [t]);
        }
    }
  }
  near(p: THREE.Vector3): Tri[] {
    return this.cells.get(`${Math.floor(p.dot(SCREEN_RIGHT) / this.size)}:${Math.floor(p.dot(SCREEN_UP) / this.size)}`) ?? [];
  }
}

const ray = new THREE.Ray();
const hit = new THREE.Vector3();

function blockers(from: THREE.Vector3, grid: ScreenGrid): { tri: Tri; at: THREE.Vector3 }[] {
  ray.set(from, ISO);
  const out: { tri: Tri; at: THREE.Vector3 }[] = [];
  for (const t of grid.near(from)) {
    if (!ray.intersectTriangle(t.a, t.b, t.c, false, hit)) continue;
    if (hit.distanceTo(from) < 0.02) continue;
    out.push({ tri: t, at: hit.clone() });
  }
  return out;
}

const inside = (x: number, y: number, b: Box, m = 0) => x >= b[0] - m && x <= b[2] + m && y >= b[1] - m && y <= b[3] + m;

function samples(): { where: string; x: number; z: number }[] {
  const solid = [...station.walls.map((w) => w.box), ...station.obstacles.map((o) => o.box), ...station.items.map((i) => i.box)];
  const areas: { where: string; box: Box }[] = [
    ...station.venues.map((v) => ({ where: `venue ${v.id}`, box: v.box })),
    ...station.paving.map((p, k) => ({ where: `paving ${k}`, box: p })),
    { where: "airlock", box: station.airlock.bridge },
  ];
  const out: { where: string; x: number; z: number }[] = [];
  for (const a of areas) {
    const b = a.box;
    const nx = Math.max(1, Math.floor((b[2] - b[0]) / STEP));
    const ny = Math.max(1, Math.floor((b[3] - b[1]) / STEP));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const x = b[0] + ((i + 0.5) * (b[2] - b[0])) / nx;
        const z = b[1] + ((j + 0.5) * (b[3] - b[1])) / ny;
        if (solid.some((s) => inside(x, z, s, CLEAR))) continue;
        out.push({ where: a.where, x, z });
      }
  }
  return out;
}

describe("seeing the engram through the station", () => {
  useStation();
  // Wired as the screen wires it: loadStation cuts its own scene and the venues' scenes; main.ts cuts the batches the
  // station's pieces join.
  const layer = loadStation();
  const scene = layer.group;
  const venues: THREE.Object3D[] = [];
  const placements = layer.placements;
  const batches = buildBatches(piecesOf(placements));
  seeThroughAll(batches.group);
  const named = <T extends THREE.Object3D>(o: T, prefix: string): T => {
    o.traverse((m) => {
      if ((m as THREE.Mesh).isMesh) m.name = `${prefix}:${m.name || (m as THREE.Mesh).geometry.type}`;
    });
    return o;
  };
  const decor = placements.flatMap((p) => [named(placed(p), p.kind), ...extrasOf(p).map((e, k) => named(placedExtra(e, `${p.id}.extra${k}`), `${p.kind}.extra`))]);
  const tris = [...trianglesOf([scene, ...venues], (m) => m), ...trianglesOf(decor, (m) => materialClass(m) ?? m)];
  const grid = new ScreenGrid(tris);
  const spots = samples();

  it("samples every venue, the roads and the airlock, and finds real walls in the way", () => {
    for (const v of station.venues) expect(spots.some((s) => s.where === `venue ${v.id}`), v.id).toBe(true);
    expect(spots.some((s) => s.where === "airlock")).toBe(true);
    const blocked = spots.filter((s) => bodyPoints(s.x, s.z).some((p) => blockers(p, grid).length > 0));
    expect(blocked.length).toBeGreaterThan(20);
  });

  it("leaves nothing opaque between the camera and the engram anywhere it can stand", () => {
    const bad = new Set<string>();
    for (const s of spots) {
      const at = new THREE.Vector3(s.x, 0, s.z);
      for (const p of bodyPoints(s.x, s.z))
        for (const { tri, at: h } of blockers(p, grid)) {
          const keep = seeKeep(h, at);
          if (tri.exempt || !seesThrough(tri.material) || keep > SEE.keep + 1e-6) bad.add(`${s.where} (${s.x.toFixed(1)}, ${s.z.toFixed(1)}): ${tri.name || tri.material.type} at (${h.x.toFixed(2)}, ${h.y.toFixed(2)}, ${h.z.toFixed(2)}) keeps ${keep.toFixed(2)}${seesThrough(tri.material) ? "" : ", not cut"}`);
        }
    }
    expect([...bad].slice(0, 40)).toEqual([]);
  });

  it("cuts only in front of the engram, inside a window round its silhouette, and fades the window's edge", () => {
    const at = new THREE.Vector3(0, 0, 0);
    expect(seeKeep(new THREE.Vector3(0, 1, 0).addScaledVector(ISO, 2), at)).toBeCloseTo(SEE.keep);
    expect(seeKeep(new THREE.Vector3(0, 1, 0).addScaledVector(ISO, -2), at)).toBe(1);
    expect(seeKeep(new THREE.Vector3(0, 1, 0).addScaledVector(ISO, 2).addScaledVector(SCREEN_RIGHT, 2), at)).toBe(1);
    const edge = seeKeep(new THREE.Vector3(0, 1, 0).addScaledVector(ISO, 2).addScaledVector(SCREEN_RIGHT, SEE.half + SEE.soft / 2), at);
    expect(edge).toBeGreaterThan(SEE.keep);
    expect(edge).toBeLessThan(1);
    expect(seeKeep(new THREE.Vector3(0, 1, 0).addScaledVector(ISO, 2), at, 0)).toBe(1);
    expect(seeKeep(new THREE.Vector3(0.3, 0.01, 0.3), at)).toBe(1);
  });

  it("catches a surface left without the cut in front of the engram", () => {
    const s = spots.find((p) => p.where.startsWith("venue"))!;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.1), new THREE.MeshStandardMaterial());
    wall.position.copy(new THREE.Vector3(s.x, 1, s.z).addScaledVector(ISO, 1.5));
    wall.lookAt(wall.position.clone().add(ISO));
    const own = new ScreenGrid(trianglesOf([wall], (m) => m));
    const hits = bodyPoints(s.x, s.z).flatMap((p) => blockers(p, own));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => !seesThrough(h.tri.material))).toBe(true);
    seeThrough(wall.material);
    expect(hits.every((h) => seesThrough(h.tri.material) && seeKeep(h.at, new THREE.Vector3(s.x, 0, s.z)) <= SEE.keep + 1e-6)).toBe(true);
  });

  it("patches every station material's shader once, after its own hook, with the cut in the fragment stage", () => {
    for (const lib of ["standard", "physical"] as const) {
      const m = lib === "standard" ? new THREE.MeshStandardMaterial() : new THREE.MeshPhysicalMaterial();
      let own = 0;
      m.onBeforeCompile = () => void own++;
      seeThrough(m);
      seeThrough(m);
      const shader = { vertexShader: THREE.ShaderLib[lib].vertexShader, fragmentShader: THREE.ShaderLib[lib].fragmentShader, uniforms: {} as Record<string, THREE.IUniform> };
      m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      expect(own).toBe(1);
      expect(shader.vertexShader).toContain("vSeeWorld = (uSeeViewInverse * mvPosition).xyz;");
      expect(shader.fragmentShader).toContain("discard;");
      expect(Object.keys(shader.uniforms)).toContain("uSeeAt");
      expect(m.customProgramCacheKey()).toContain("see");
    }
  });
});
