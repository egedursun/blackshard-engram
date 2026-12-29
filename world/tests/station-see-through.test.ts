import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Box } from "../src/house";
import { extrasOf, pieces as piecesOf, placed, placedExtra } from "../src/items/catalog";
import { ISO } from "../src/scene/camera";
import { GHOSTING, Ghosting, bodyPoints, coverage, nonSolid, ownerParts } from "../src/scene/occlusion";
import { buildBatches } from "../src/scene/instancer";
import { buildBuilding } from "../src/scene/building";
import { loadStation } from "../src/station";
import { NOT_WALLS, StationWalls, WALL_GHOST, isHideable } from "../src/station/ghostwalls";
import { station } from "../src/station/layout";
import { useStation } from "./station-setup";

// The see-through gate: wherever the engram stands in a venue, on a road or in the airlock, whatever stands between
// it and the camera ghosts the way house furniture does. Rays from points on the engram's body run toward the camera.
// Every station wall, partition, frame or kerb piece they meet must be one the station ghosts for that spot; every
// station decor piece or venue item they meet must be one the house's own ghosting ghosts (by the house's rule).
// And nothing ghosts that is not in the way.
const STEP = 1.2;
const CLEAR = 0.25;

type Tri = { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; name: string; wall: string | null; owner: string | null };

function trianglesOf(roots: THREE.Object3D[], walls: StationWalls | null, owner: (o: THREE.Object3D) => string | null): Tri[] {
  const byMesh = new Map<THREE.Mesh, Map<number, string>>();
  if (walls)
    for (const [key, p] of walls.pieces) {
      const m = byMesh.get(p.mesh) ?? new Map<number, string>();
      m.set(p.id, key);
      byMesh.set(p.mesh, m);
    }
  const out: Tri[] = [];
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || nonSolid(mesh.name)) return;
      const chain: string[] = [];
      for (let p: THREE.Object3D | null = mesh; p; p = p.parent) {
        if (!p.visible) return;
        chain.unshift(p.name || p.type);
      }
      const name = chain.join(" > ");
      if (NOT_WALLS.test(name) || name.includes("station.ghosts")) return;
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (material.opacity < 1) return;
      const pos = mesh.geometry.attributes.position;
      const index = mesh.geometry.index;
      const ids = mesh.geometry.attributes.pieceId as THREE.BufferAttribute | undefined;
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
      const keys = byMesh.get(mesh);
      mats.forEach((m, k) => {
        for (let t = 0; t + 2 < n; t += 3) {
          const vi = (j: number) => (index ? index.getX(t + j) : t + j);
          const at = (j: number) => new THREE.Vector3().fromBufferAttribute(pos, vi(j)).applyMatrix4(m);
          const id = ids ? (inst.isInstancedMesh ? ids.getX(k) : ids.getX(vi(0))) : 0;
          out.push({ a: at(0), b: at(1), c: at(2), name, wall: id && keys ? keys.get(id) ?? null : null, owner: owner(mesh) });
        }
      });
    });
  }
  return out;
}

// Every ray runs along ISO, so triangles are bucketed by where they fall on the screen plane.
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();
const UP = new THREE.Vector3().crossVectors(ISO, RIGHT).normalize();
class ScreenGrid {
  private cells = new Map<string, Tri[]>();
  constructor(
    tris: Tri[],
    private size = 0.5,
  ) {
    for (const t of tris) {
      const xs = [t.a, t.b, t.c].map((p) => p.dot(RIGHT));
      const ys = [t.a, t.b, t.c].map((p) => p.dot(UP));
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
    return this.cells.get(`${Math.floor(p.dot(RIGHT) / this.size)}:${Math.floor(p.dot(UP) / this.size)}`) ?? [];
  }
}

const ray = new THREE.Ray();
const hit = new THREE.Vector3();
function blockers(from: THREE.Vector3, grid: ScreenGrid): Tri[] {
  ray.set(from, ISO);
  return grid.near(from).filter((t) => ray.intersectTriangle(t.a, t.b, t.c, false, hit) && hit.distanceTo(from) >= 0.02);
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

describe("seeing the engram through the station, the house's way", () => {
  useStation();
  // Wired as main.ts wires it: the station's group, and the house's walls for an engram outside behind them.
  const layer = loadStation();
  const walls = layer.walls;
  const house = buildBuilding().group;
  walls.register(house);
  const batches = buildBatches(piecesOf(layer.placements));
  const decorParts = ownerParts(piecesOf(layer.placements), batches.prototype);
  const decor = layer.placements.flatMap((p) => {
    const g = placed(p);
    g.userData.owner = p.id;
    return [g, ...extrasOf(p).map((e, k) => Object.assign(placedExtra(e, `${p.id}.extra${k}`), { userData: { owner: p.id } }))];
  });
  const ownerOf = (o: THREE.Object3D) => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.userData.owner) return p.userData.owner as string;
    return null;
  };
  const tris = [...trianglesOf([layer.group, house], walls, () => null), ...trianglesOf(decor, null, ownerOf)];
  const grid = new ScreenGrid(tris);
  const spots = samples();

  it("splits the station's merged meshes into pieces and samples every venue, the roads and the airlock", () => {
    expect(walls.pieces.size).toBeGreaterThan(200);
    for (const v of station.venues) expect(spots.some((s) => s.where === `venue ${v.id}`), v.id).toBe(true);
    expect(spots.some((s) => s.where === "airlock")).toBe(true);
    expect(spots.filter((s) => bodyPoints(s.x, s.z).some((p) => blockers(p, grid).some((t) => t.wall))).length).toBeGreaterThan(20);
  });

  it("ghosts every wall piece in the way, every decor piece in the way by the house's rule, and nothing else", () => {
    const bad = new Set<string>();
    for (const s of spots) {
      const points = bodyPoints(s.x, s.z);
      const at = { x: s.x, z: s.z };
      const ghosted = new Set(walls.blocking(points));
      const decorShown = new Ghosting(decorParts).update(points, at, 0, new Set());
      const hitWalls = new Set<string>();
      for (const p of points)
        for (const t of blockers(p, grid)) {
          if (t.wall) {
            hitWalls.add(t.wall);
            if (!ghosted.has(t.wall)) bad.add(`${s.where} (${s.x.toFixed(1)}, ${s.z.toFixed(1)}): ${t.name} piece ${t.wall} is in the way but does not ghost`);
          } else if (t.owner) {
            const k = coverage(decorParts.get(t.owner)!, points);
            if (k >= GHOSTING.enter && !decorShown.has(t.owner)) bad.add(`${s.where} (${s.x.toFixed(1)}, ${s.z.toFixed(1)}): ${t.owner} covers ${(k * 100).toFixed(0)}% of the body but does not ghost`);
          } else bad.add(`${s.where} (${s.x.toFixed(1)}, ${s.z.toFixed(1)}): ${t.name} is in the way and is no ghostable piece`);
        }
      for (const id of ghosted) if (!hitWalls.has(id)) bad.add(`${s.where} (${s.x.toFixed(1)}, ${s.z.toFixed(1)}): ${walls.pieces.get(id)!.mesh.name} piece ${id} ghosts but hides nothing`);
    }
    expect([...bad].slice(0, 40)).toEqual([]);
  });

  it("hides a piece in its merged mesh and draws it again as a ghost at the house's opacity, then brings it back", () => {
    const s = spots.find((p) => bodyPoints(p.x, p.z).some((q) => blockers(q, grid).some((t) => t.wall)))!;
    const points = bodyPoints(s.x, s.z);
    walls.update(points, { x: s.x, z: s.z }, 0);
    const shown = walls.shown();
    expect(shown.length).toBeGreaterThan(0);
    for (const id of shown) expect(isHideable(walls.pieces.get(id)!.mesh.material as THREE.Material)).toBe(true);
    const ghosts = walls.group.children;
    // One ghost (with its depth pass) per material, however many pieces are hidden.
    const materials = new Set(shown.map((id) => walls.pieces.get(id)!.mesh.material));
    expect(ghosts.length).toBe(materials.size);
    for (const g of ghosts)
      g.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m && m.name !== "ghost.depth") {
          expect(m.transparent).toBe(true);
          expect(m.opacity).toBeLessThanOrEqual(0.26 + 1e-6);
        }
      });
    walls.update(null, { x: s.x, z: s.z }, 10);
    expect(walls.shown()).toEqual([]);
    expect(walls.group.children.length).toBe(0);
  });

  it("never splits a moving robot or a backdrop, and caps how many pieces hide at once", () => {
    for (const p of walls.pieces.values()) {
      const chain: string[] = [];
      for (let o: THREE.Object3D | null = p.mesh; o; o = o.parent) chain.unshift(o.name || o.type);
      expect(NOT_WALLS.test(chain.join(" > ")), chain.join(" > ")).toBe(false);
    }
    expect(WALL_GHOST.max).toBeGreaterThanOrEqual(16);
  });
});
