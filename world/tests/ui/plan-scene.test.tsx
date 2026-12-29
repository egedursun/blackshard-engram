import { render } from "@testing-library/react";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { extrasOf, loadLateItems, placed, placedExtra, placements } from "../../src/items/catalog";
import type { Placement } from "../../src/items/spec";
import { INFO } from "../../src/panel/info-copy";
import { RoomsSection } from "../../src/panel/rooms";
import { PLAN_DATA } from "../../src/panel/rooms-data";
import { buildBuilding } from "../../src/scene/building";
import { nonSolid } from "../../src/scene/occlusion";
import { loadStation } from "../../src/station";
import { stationPlan } from "../../src/station/plan";

// The plan is checked against the 3D world itself, not against any one data file. The house and the station are built
// headless the way the screen builds them: the house's walls and every placed item and decor piece, the station's
// layer (its floor, hull, kerbs, gates and airlock, and every venue's own scene) and every station piece, from
// whatever data or generator made them. Every surface that rises from the floor must then stand on something the plan
// draws: a furniture silhouette, a venue wall, a gate, the airlock, or within reach of an outline (room, space,
// venue, section, station hull). A new source of things in the world that the plan does not draw fails here.
const LOW = 0.6;
const FLAT = 0.08;
// A surface whose top is at or under the floor line rises from nothing: the station floor slab's own body where it is cut
// around the beach's water, or a pool's shell under its water.
const UNDER = 0.005;
const NEAR_OUTLINE = 0.5;
const IN_RECT = 0.06;

// What the plan leaves out on purpose, by kind of object, each with its reason. Everything else must be drawn.
export const NOT_ON_PLAN: { kind: string; reason: string; match: (chain: string) => boolean }[] = [
  { kind: "robots and what they carry", reason: "they move; the plan shows places and furniture, not who walks there", match: (c) => /(^|[ >.])(robot|held|service)([ >.]|$)/.test(c) },
  { kind: "door leaves", reason: "they swing in the gaps the plan leaves in walls", match: (c) => /door/.test(c) },
  { kind: "seats pulled up to a table, desk or station (an item's extras)", reason: "they slide in and out with use; the plan draws the table they belong to", match: (c) => /\.extra\d+( |$)/.test(c) },
  { kind: "the sky around the house", reason: "a backdrop beyond the hull, not on any floor", match: (c) => /(^| > )space( > |$)/.test(c) },
  { kind: "the house's outer deck and its equipment", reason: "outside every room; the plan draws the deck's edge around the house", match: (c) => /(^| > )exterior( > |$|\.)/.test(c) },
];
// Geometric exclusions (not object kinds): a surface no taller than FLAT is a floor finish (paving, rugs, turf runners), one starting above LOW
// hangs overhead (canopies, awnings, tree crowns, pergola roofs, lamp heads, shelves' contents high up), and one whose top is under UNDER lies
// below the floor.

type Rect = [number, number, number, number];
type Seg = [number, number, number, number];

function planShapes(container: HTMLElement): { rects: Rect[]; segs: Seg[] } {
  const rects: Rect[] = [];
  for (const sel of ["[data-silhouette]", "[data-plan-wall]", "[data-plan-gate]"]) for (const e of container.querySelectorAll(sel)) rects.push(e.getAttribute(sel.slice(1, -1))!.split(",").map(Number) as Rect);
  const a = container.querySelector("[data-plan-airlock]");
  if (a) {
    const ax = Number(a.getAttribute("x"));
    const ay = Number(a.getAttribute("y"));
    rects.push([ax, ay, ax + Number(a.getAttribute("width")), ay + Number(a.getAttribute("height"))]);
  }
  const segs: Seg[] = [];
  for (const poly of container.querySelectorAll("svg[data-plan] polygon")) {
    if ((poly.getAttribute("class") ?? "").includes("0.025")) continue;
    const p = poly.getAttribute("points")!.split(" ").map((q) => q.split(",").map(Number));
    for (let i = 0; i < p.length; i++) segs.push([p[i][0], p[i][1], p[(i + 1) % p.length][0], p[(i + 1) % p.length][1]]);
  }
  for (const path of container.querySelectorAll("svg[data-plan] path")) for (const m of (path.getAttribute("d") ?? "").matchAll(/M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/g)) segs.push([Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]);
  return { rects, segs };
}

function segDist(x: number, y: number, s: Seg): number {
  const [x1, y1, x2, y2] = s;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l)) : 0;
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

class Coverage {
  private rects = new Map<string, Rect[]>();
  private segs = new Map<string, Seg[]>();
  constructor(shapes: { rects: Rect[]; segs: Seg[] }) {
    for (const r of shapes.rects) this.put(this.rects, r[0] - IN_RECT, r[1] - IN_RECT, r[2] + IN_RECT, r[3] + IN_RECT, r);
    for (const s of shapes.segs) this.put(this.segs, Math.min(s[0], s[2]) - NEAR_OUTLINE, Math.min(s[1], s[3]) - NEAR_OUTLINE, Math.max(s[0], s[2]) + NEAR_OUTLINE, Math.max(s[1], s[3]) + NEAR_OUTLINE, s);
  }
  private put<T>(m: Map<string, T[]>, x0: number, y0: number, x1: number, y1: number, v: T): void {
    for (let i = Math.floor(x0); i <= Math.floor(x1); i++)
      for (let j = Math.floor(y0); j <= Math.floor(y1); j++) {
        const k = `${i}:${j}`;
        const l = m.get(k);
        if (l) l.push(v);
        else m.set(k, [v]);
      }
  }
  covers(x: number, y: number): boolean {
    const k = `${Math.floor(x)}:${Math.floor(y)}`;
    if ((this.rects.get(k) ?? []).some((r) => x >= r[0] - IN_RECT && x <= r[2] + IN_RECT && y >= r[1] - IN_RECT && y <= r[3] + IN_RECT)) return true;
    return (this.segs.get(k) ?? []).some((s) => segDist(x, y, s) <= NEAR_OUTLINE);
  }
}

// Every surface rising from the floor, as floor points (one per 0.25 m cell per object), with the object it belongs to.
function standing(roots: THREE.Object3D[]): Map<string, { x: number; y: number }[]> {
  const out = new Map<string, { x: number; y: number }[]>();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const chain: string[] = [];
      for (let p: THREE.Object3D | null = mesh; p; p = p.parent) {
        if (!p.visible) return;
        chain.unshift(p.name || p.type);
      }
      const name = chain.join(" > ");
      if (nonSolid(mesh.name) || NOT_ON_PLAN.some((n) => n.match(name))) return;
      const pos = mesh.geometry.attributes.position;
      const index = mesh.geometry.index;
      const n = index ? index.count : pos.count;
      const mats: THREE.Matrix4[] = [];
      const inst = mesh as THREE.InstancedMesh;
      if (inst.isInstancedMesh) {
        const mi = new THREE.Matrix4();
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, mi);
          mats.push(mesh.matrixWorld.clone().multiply(mi));
        }
      } else mats.push(mesh.matrixWorld);
      const seen = new Set<string>();
      const list = out.get(name) ?? [];
      for (const m of mats)
        for (let t = 0; t + 2 < n; t += 3) {
          const at = (k: number, v: THREE.Vector3) => v.fromBufferAttribute(pos, index ? index.getX(t + k) : t + k).applyMatrix4(m);
          at(0, a);
          at(1, b);
          at(2, c);
          const lo = Math.min(a.y, b.y, c.y);
          const hi = Math.max(a.y, b.y, c.y);
          if (lo > LOW || hi - lo <= FLAT || hi <= UNDER) continue;
          const x = (a.x + b.x + c.x) / 3;
          const y = (a.z + b.z + c.z) / 3;
          const k = `${Math.round(x * 4)}:${Math.round(y * 4)}`;
          if (seen.has(k)) continue;
          seen.add(k);
          list.push({ x, y });
        }
      if (list.length) out.set(name, list);
    });
  }
  return out;
}

function placedAll(list: Placement[]): THREE.Object3D[] {
  return list.flatMap((p) => [placed(p), ...extrasOf(p).map((e, k) => placedExtra(e, `${p.id}.extra${k}`))]);
}

function uncovered(found: Map<string, { x: number; y: number }[]>, cover: Coverage): string[] {
  const bad: string[] = [];
  for (const [name, pts] of found) {
    const miss = pts.filter((p) => !cover.covers(p.x, p.y));
    if (miss.length) bad.push(`${name}: ${miss.length}/${pts.length} floor points off the plan, e.g. (${miss[0].x.toFixed(2)}, ${miss[0].y.toFixed(2)})`);
  }
  return bad.sort();
}

describe("the About plan draws everything that stands on the floor of the 3D world", () => {
  it("covers the house: its walls, every item and every decor piece", async () => {
    await loadLateItems();
    const g = INFO.en.guide;
    const { container } = render(<RoomsSection lang="en" p={g.plan} kicker="" title="" body="" roles={g.rooms} data={PLAN_DATA} station={null} />);
    const cover = new Coverage(planShapes(container));
    const found = standing([buildBuilding().group, ...placedAll(placements())]);
    expect(found.size).toBeGreaterThan(100);
    expect(uncovered(found, cover)).toEqual([]);
  });

  it("covers the station: its floor, hull, kerbs, gates and airlock, every venue's own scene and every piece on its roads and in its venues", () => {
    const layer = loadStation();
    const g = INFO.en.guide;
    const { container } = render(<RoomsSection lang="en" p={g.plan} kicker="" title="" body="" roles={g.rooms} data={PLAN_DATA} station={stationPlan()} />);
    const cover = new Coverage(planShapes(container));
    const found = standing([layer.group, ...placedAll(layer.placements)]);
    expect(found.size).toBeGreaterThan(100);
    expect(uncovered(found, cover)).toEqual([]);
  });

  it("catches a piece the plan does not draw", () => {
    const g = INFO.en.guide;
    const { container } = render(<RoomsSection lang="en" p={g.plan} kicker="" title="" body="" roles={g.rooms} data={PLAN_DATA} station={stationPlan()} />);
    const cover = new Coverage(planShapes(container));
    const stray = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1, 0.6), new THREE.MeshStandardMaterial());
    stray.name = "stray bench";
    // In the middle of a road's paving, clear of every bed, kerb and outline.
    const road = stationPlan().paving[0];
    stray.position.set((road[0] + road[2]) / 2 + 9.3, 0.5, (road[1] + road[3]) / 2);
    expect(uncovered(standing([stray]), cover).length).toBe(1);
  });
});
