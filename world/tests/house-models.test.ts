import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { house, type HouseItem } from "../src/house";
import { DECOR_MODELS, ITEM_MODELS, PARTITIONS, pieces, placements, stationItemPlacements, stationObstacles, stationPlacements } from "../src/items/catalog";
import { nonSolid } from "../src/scene/occlusion";
import { station } from "../src/station/layout";
import { KAFE, STATION_LIMITS } from "../src/station/rules";
import { angleGap, cardinal, entryNormal, seated } from "../src/items/place";
import { wallPieces } from "../src/scene/building";
import { buildBatches } from "../src/scene/instancer";
import { intersects, type OBB } from "./obb";
import { DEG, FIT, boxObb, builtAll, frontYaw, obbsOf, only, specOf, worldBox } from "./models";

const pick = only(process.env.MODELS);
const OFF_AXIS_LOOKS = new Set(["shower_1"]);
const layout = (name: string) => JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "layout", name), "utf8")) as { items: { id: string; item: string }[] };
const STATION_IDS = new Set([...stationPlacements(), ...stationItemPlacements()].map((p) => p.id));
const allItems: HouseItem[] = [...house.items, ...station.items];

function footprint(root: THREE.Object3D, station: boolean): THREE.Box3 {
  if (!station) return worldBox(root);
  const out = new THREE.Box3();
  const part = new THREE.Box3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || nonSolid(m.name)) return;
    for (let q: THREE.Object3D | null = m; q; q = q.parent) if (!q.visible) return;
    part.setFromObject(m);
    if (part.min.y < STATION_LIMITS.headClearance) out.union(part);
  });
  return out;
}

function expectedYaw(id: string): { yaw: number; raw: number; exact: boolean } {
  const h = allItems.find((i) => i.id === id)!;
  const spec = ITEM_MODELS[h.item];
  if (seated(h)) {
    const raw = Math.atan2(h.pose_look[0] - h.pose[0], h.pose_look[1] - h.pose[1]);
    const exact = spec.facing === "exact";
    return { yaw: exact ? raw : cardinal(raw), raw, exact };
  }
  const n = entryNormal(h.box, h.stand, h.look);
  const raw = Math.atan2(n[0], n[1]);
  return { yaw: raw, raw, exact: false };
}

describe("model coverage (spec 16)", () => {
  it("has a model for every item kind and every decor name in ev-yerlesimi.json", () => {
    const missingItems = [...new Set(house.items.map((i) => i.item))].filter((k) => !ITEM_MODELS[k]);
    const missingDecor = [...new Set(house.obstacles.map((o) => o.name))].filter((k) => !DECOR_MODELS[k] && !PARTITIONS[k]);
    expect(missingItems).toEqual([]);
    expect(missingDecor).toEqual([]);
  });

  it("places every item the house and station layouts declare, kind by kind, and every obstacle that is not a wall partition", () => {
    const ps = placements();
    const declared = [...layout("ev-yerlesimi.json").items, ...layout("istasyon.json").items];
    const perKind = (kinds: string[]) => kinds.reduce<Record<string, number>>((n, k) => ({ ...n, [k]: (n[k] ?? 0) + 1 }), {});
    const placed = ps.filter((p) => p.source === "item");
    expect(layout("ev-yerlesimi.json").items.length).toBeGreaterThan(0);
    expect(layout("istasyon.json").items.length).toBeGreaterThan(0);
    expect(placed.map((p) => p.id).sort()).toEqual(declared.map((i) => i.id).sort());
    expect(perKind(placed.map((p) => p.kind))).toEqual(perKind(declared.map((i) => i.item)));
    expect(ps.filter((p) => p.source === "obstacle")).toHaveLength(house.obstacles.filter((o) => !PARTITIONS[o.name]).length + stationObstacles().length);
    for (const b of builtAll().filter(pick)) expect(worldBox(b.root).isEmpty(), b.p.id).toBe(false);
  });
});

describe("model bounds (spec 16: within 5 cm of the box)", () => {
  it("fits every model's footprint to its layout box, below head clearance (STATION_LIMITS.headClearance); only station canopy parts wholly above it may overhang, and a station seat's box spans its own chairs", () => {
    const bad: string[] = [];
    for (const b of builtAll().filter(pick)) {
      const wb = footprint(b.root, STATION_IDS.has(b.p.id));
      if (STATION_IDS.has(b.p.id)) for (const e of b.extras) wb.union(footprint(e, true));
      const box = b.p.box;
      const diffs = [wb.min.x - box[0], wb.min.z - box[1], wb.max.x - box[2], wb.max.z - box[3]];
      if (diffs.some((d) => Math.abs(d) > FIT + 1e-6)) bad.push(`${b.p.id} ${diffs.map((d) => d.toFixed(3)).join(" ")}`);
      if (!(wb.max.y > 0.01) || wb.min.y < -0.01) bad.push(`${b.p.id} height ${wb.min.y.toFixed(3)}..${wb.max.y.toFixed(3)}`);
    }
    expect(bad).toEqual([]);
  });
});

describe("model facing (look and pose_look within 2°)", () => {
  it("turns every item toward its user or along its seat direction, a station seat's look turned toward the camera by the café seat turn", () => {
    const bad: string[] = [];
    for (const b of builtAll().filter(pick)) {
      if (b.p.source !== "item") continue;
      const e = expectedYaw(b.p.id);
      const got = frontYaw(b.root);
      if (angleGap(got, e.yaw) > 2 * DEG) bad.push(`${b.p.id} model ${(got / DEG).toFixed(1)} expected ${(e.yaw / DEG).toFixed(1)}`);
      const cameraTurn = STATION_IDS.has(b.p.id) && seated(allItems.find((i) => i.id === b.p.id)!) && Math.abs(angleGap(e.raw, cardinal(e.raw)) - KAFE.seat.turn) < 2 * DEG;
      if (!e.exact && angleGap(e.raw, cardinal(e.raw)) > 2 * DEG && !OFF_AXIS_LOOKS.has(b.p.id) && !cameraTurn) bad.push(`${b.p.id} off-axis look ${(e.raw / DEG).toFixed(1)}`);
    }
    expect(bad).toEqual([]);
  });

  it("points every screen and board face at the side its user stands on", () => {
    const bad: string[] = [];
    let seen = 0;
    for (const b of builtAll().filter(pick)) {
      const h = b.p.item;
      if (!h || seated(h)) continue;
      const toUser = new THREE.Vector3(h.stand[0] - b.p.x, 0, h.stand[1] - b.p.z).normalize();
      b.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !(m.name.startsWith("screen") || m.name.startsWith("face."))) return;
        seen++;
        const n = new THREE.Vector3(0, 0, 1).transformDirection(m.matrixWorld);
        const flat = new THREE.Vector3(n.x, 0, n.z);
        if (flat.length() < 0.2) return;
        if (flat.normalize().dot(toUser) < 0.5) bad.push(`${b.p.id}/${m.name}`);
      });
    }
    if (!process.env.MODELS) expect(seen).toBeGreaterThan(40);
    expect(bad).toEqual([]);
  });

  it("gives every chair, stool and seat extra a facing toward its own item", () => {
    const bad: string[] = [];
    for (const b of builtAll().filter(pick)) {
      for (const g of b.extras) {
        const name = g.children[0]?.name ?? "";
        if (!name.startsWith("chair")) continue;
        if (name === "chair.stool") continue;
        const at = new THREE.Vector3();
        g.getWorldPosition(at);
        const f = new THREE.Vector3(0, 0, 1).transformDirection(g.matrixWorld);
        const wb = worldBox(b.root);
        const c = new THREE.Vector3();
        wb.getCenter(c);
        const nearest = new THREE.Vector3(Math.min(Math.max(at.x, wb.min.x), wb.max.x), 0, Math.min(Math.max(at.z, wb.min.z), wb.max.z));
        const to = nearest.sub(new THREE.Vector3(at.x, 0, at.z));
        if (to.length() < 1e-3) {
          const edges: [number, THREE.Vector3][] = [
            [at.x - wb.min.x, new THREE.Vector3(1, 0, 0)],
            [wb.max.x - at.x, new THREE.Vector3(-1, 0, 0)],
            [at.z - wb.min.z, new THREE.Vector3(0, 0, 1)],
            [wb.max.z - at.z, new THREE.Vector3(0, 0, -1)],
          ];
          to.copy(edges.reduce((x, y) => (y[0] < x[0] ? y : x))[1]);
        }
        to.normalize();
        const gap = Math.acos(Math.min(1, Math.max(-1, to.dot(new THREE.Vector3(f.x, 0, f.z).normalize()))));
        if (gap > 2 * DEG) bad.push(`${g.name} off by ${(gap / DEG).toFixed(1)}°`);
      }
    }
    expect(bad).toEqual([]);
  });
});

type Solid = { owner: string; piece: string; box: THREE.Box3; obbs: { name: string; obb: OBB }[] };

function collectSolids(): Solid[] {
  const out: Solid[] = [];
  for (const b of builtAll()) {
    out.push({ owner: b.p.id, piece: b.p.id, box: worldBox(b.root), obbs: obbsOf(b.root) });
    for (const g of b.extras) out.push({ owner: b.p.id, piece: g.name, box: worldBox(g), obbs: obbsOf(g) });
  }
  wallPieces().forEach((w, k) => {
    const obb = boxObb(w.box, w.y0, w.y1);
    out.push({ owner: `wall#${k}`, piece: `wall#${k}`, box: new THREE.Box3(new THREE.Vector3(w.box[0], w.y0, w.box[1]), new THREE.Vector3(w.box[2], w.y1, w.box[3])), obbs: [{ name: w.kind, obb }] });
  });
  return out;
}

describe("clearance between models (no clipping)", () => {
  it("keeps every item, extra and decor clear of every other one and of every wall", () => {
    const solids = collectSolids();
    const focus = solids.filter((s) => s.owner.startsWith("wall#") || builtAll().some((b) => b.p.id === s.owner && pick(b)));
    const hits: string[] = [];
    for (let i = 0; i < focus.length; i++) {
      for (let j = i + 1; j < focus.length; j++) {
        const a = focus[i];
        const b = focus[j];
        if (a.piece === b.piece) continue;
        if (a.owner.startsWith("wall#") && b.owner.startsWith("wall#")) continue;
        if (!a.box.intersectsBox(b.box)) continue;
        const hit = a.obbs.find((x) => b.obbs.some((y) => intersects(x.obb, y.obb)));
        if (hit) {
          const other = b.obbs.find((y) => intersects(hit.obb, y.obb))!;
          hits.push(`${a.piece}/${hit.name} x ${b.piece}/${other.name}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("instancing (one geometry per kind of copy)", () => {
  const all = pieces();
  const batches = buildBatches(all);

  it("adds each variant's geometry once and draws its copies as instances", () => {
    const s = batches.stats;
    expect(s.pieces).toBe(all.length);
    expect(s.geometries).toBe(Object.values(s.geometriesByKey).reduce((a, b) => a + b, 0));
    expect(s.instances).toBe(Object.entries(s.copiesByKey).reduce((a, [k, n]) => a + n * s.geometriesByKey[k], 0));
    const batchGeometries = batches.group.children.reduce((a, c) => a + ((c as THREE.BatchedMesh).isBatchedMesh ? (c as unknown as { _geometryCount: number })._geometryCount : 0), 0);
    expect(batchGeometries).toBe(s.geometries);
    expect(s.instances).toBeGreaterThan(s.geometries);
    expect(s.batches).toBeLessThan(140);
  });

  it("shares one prototype between same-size copies of a repeated item", () => {
    const keysOf = (kind: string) => new Set(placements().filter((p) => p.kind === kind).map((p) => p.key));
    expect(keysOf("robot_bay").size).toBe(1);
    expect(keysOf("hacker_station").size).toBe(1);
    expect(keysOf("plasma_core").size).toBe(1);
    expect(keysOf("dna_helix").size).toBe(1);
    expect(keysOf("scan_cabin").size).toBe(1);
    expect(keysOf("obsidian_table").size).toBe(1);
    expect(keysOf("light_table").size).toBe(1);
    expect(keysOf("saksi").size).toBeLessThanOrEqual(6);
    const groups = new Map<string, Set<string>>();
    const counts = new Map<string, number>();
    for (const p of placements()) {
      const size = `${p.kind}|${Math.round(p.w * 100)}x${Math.round(p.d * 100)}`;
      groups.set(size, (groups.get(size) ?? new Set()).add(p.key));
      counts.set(size, (counts.get(size) ?? 0) + 1);
    }
    for (const [size, keys] of groups) {
      const n = counts.get(size)!;
      expect(keys.size, size).toBeLessThanOrEqual(2);
      if (n > 2) expect(keys.size, size).toBeLessThan(n);
    }
  });
});

describe("boards and screens seen from behind", () => {
  it("draws the back-facing copies of boards with see-through panels", () => {
    let glassy = 0;
    for (const b of builtAll()) {
      const spec = specOf(b.p);
      if (!spec.board) continue;
      const panels: THREE.Mesh[] = [];
      b.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.name.startsWith("panel")) panels.push(o as THREE.Mesh);
      });
      expect(panels.length, b.p.id).toBeGreaterThan(0);
      for (const m of panels) expect((m.material as THREE.Material).transparent, `${b.p.id}/${m.name}`).toBe(b.p.glass);
      if (b.p.glass) glassy++;
    }
    expect(glassy).toBeGreaterThan(4);
  });
});
