import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { stationText } from "../scripts/station.mjs";
import type { Box } from "../src/house";
import { house } from "../src/house";
import { DECOR_MODELS, ITEM_MODELS, buildModel, loadLateItems, placements } from "../src/items/catalog";
import { materialClass } from "../src/scene/instancer";
import { SITE_FRACTION, siteBox } from "../src/scene/exterior";
import { registerModels, stationPlacements } from "../src/station";
import { station } from "../src/station/layout";
import { DECOR as LANDSCAPE } from "../src/station/landscape";
import { DECOR as FURNITURE } from "../src/station/models";
import { STATION_LIMITS } from "../src/station/rules";
import { buildStationScene } from "../src/station/scene";
import { buildBatches } from "../src/scene/instancer";
import { BLOB_TYPES, FLAT_ROUND_TYPES } from "./blocky";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const plan = JSON.parse(readFileSync(join(root, "layout/station-plan.json"), "utf8"));
const near = (a: number, b: number, tol = 2e-3) => Math.abs(a - b) < tol;
const inBox = (x: number, y: number, b: Box) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
// Every station road model: the street furniture and the streetscape planting.
const DECOR = { ...FURNITURE, ...LANDSCAPE };
const ROUND = new Set([...BLOB_TYPES, ...FLAT_ROUND_TYPES]);

// Largest open square (side, metres) of floor inside `area` not covered by any box, on a `step` scan.
function largestOpen(area: Box, floor: (x: number, y: number) => boolean, covers: Box[], step: number): { side: number; at: [number, number] } {
  const cols = Math.ceil((area[2] - area[0]) / step);
  const rows = Math.ceil((area[3] - area[1]) / step);
  const near = (x: number, y: number) => covers.some((b) => inBox(x, y, b));
  const size = new Uint16Array(cols * rows);
  let best = 0;
  let at: [number, number] = [0, 0];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = area[0] + (i + 0.5) * step;
      const y = area[1] + (j + 0.5) * step;
      if (!floor(x, y) || near(x, y)) continue;
      const s = i && j ? 1 + Math.min(size[(j - 1) * cols + i], size[j * cols + i - 1], size[(j - 1) * cols + i - 1]) : 1;
      size[j * cols + i] = s;
      if (s > best) {
        best = s;
        at = [area[0] + (i + 1) * step, area[1] + (j + 1) * step];
      }
    }
  return { side: best * step, at };
}

describe("the station map", () => {
  it("is generated from the house and the station plan, and is not stale", () => {
    expect(readFileSync(join(root, "layout/istasyon.json"), "utf8")).toBe(stationText(root));
  });

  it("makes the house with its uncut outer deck and the station one flush square", () => {
    const [x0, y0, x1, y1] = station.hull;
    expect(near(x1 - x0, y1 - y0)).toBe(true);
    expect(plan.site_fraction).toBe(SITE_FRACTION);
    station.house_block.forEach((v, k) => expect(near(v, siteBox()[k])).toBe(true));
    expect(near(x1, station.house_block[2]) && near(y1, station.house_block[3])).toBe(true);
    const area = station.deck.reduce((a, d) => a + (d[2] - d[0]) * (d[3] - d[1]), 0);
    const block = (station.house_block[2] - station.house_block[0]) * (station.house_block[3] - station.house_block[1]);
    expect(near(area + block, (x1 - x0) * (y1 - y0), 0.05)).toBe(true);
  });

  it("separates every venue from the house and from its neighbours by roads 1.7 corridors (4.83 m) wide", () => {
    expect(station.path_w).toBe(4.83);
    expect(near(station.path_w, 1.7 * plan.corridor, 0.005)).toBe(true);
    for (const b of station.bands) expect(near(Math.min(b.box[2] - b.box[0], b.box[3] - b.box[1]), station.path_w), b.id).toBe(true);
    for (const v of station.venues) {
      const r = (v.box[2] - v.box[0]) / (v.box[3] - v.box[1]);
      expect(Math.max(r, 1 / r), v.id).toBeLessThanOrEqual(STATION_LIMITS.squareness);
      for (const o of station.venues) if (o !== v) expect(v.box[0] >= o.box[2] - 1e-6 || v.box[2] <= o.box[0] + 1e-6 || v.box[1] >= o.box[3] - 1e-6 || v.box[3] <= o.box[1] + 1e-6, `${v.id}/${o.id}`).toBe(true);
    }
  });

  it("puts the café street's gate straight across the road from the airlock", () => {
    const kafe = station.venues.find((v) => v.id === "kafe")!;
    const g = kafe.gates[0];
    expect(g.side).toBe("south");
    expect(near((g.box[0] + g.box[2]) / 2, station.airlock.x)).toBe(true);
    expect(near(g.box[3], station.airlock.bridge[1] - station.path_w)).toBe(true);
  });

  it("leaves no open floor larger than 3 x 3 m anywhere outside a venue still to come", () => {
    const pending = station.venues.flatMap((v) => (v.pending ? [v.box] : v.sections.filter((s) => s.pending).map((s) => s.box)));
    const covers: Box[] = [...station.walls.map((w) => w.box), ...station.obstacles.map((o) => o.box), ...station.items.map((i) => i.box)];
    const floor = (x: number, y: number) => (station.deck.some((d) => inBox(x, y, d)) || inBox(x, y, station.airlock.bridge)) && !pending.some((b) => inBox(x, y, b));
    const found = largestOpen(station.hull, floor, covers, STATION_LIMITS.scan);
    expect(found.side, `an open ${found.side.toFixed(2)} m square ends at ${found.at.map((v) => v.toFixed(2))}`).toBeLessThanOrEqual(STATION_LIMITS.open);
  });

  it("catches an open floor patch: a road with one bed taken out fails the scan", () => {
    const covers: Box[] = [...station.walls.map((w) => w.box), ...station.obstacles.filter((o) => o.name !== "istasyon havuzu").map((o) => o.box)];
    const cross = station.plazas[0];
    const found = largestOpen(cross, () => true, covers, STATION_LIMITS.scan);
    expect(found.side).toBeGreaterThan(STATION_LIMITS.open);
  });

  it("dresses every road piece, venue item and the whole scene with boxes, nothing round", () => {
    registerModels();
    for (const o of station.obstacles) expect(DECOR_MODELS[o.name], o.name).toBeDefined();
    for (const i of station.items) expect(ITEM_MODELS[i.item], i.item).toBeDefined();
    const seen = new Set<string>();
    const check = (owner: string, g: THREE.Object3D) =>
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          seen.add(m.geometry.type);
          expect(ROUND.has(m.geometry.type), `${owner}: ${m.name} is a ${m.geometry.type}`).toBe(false);
        }
      });
    for (const [name, spec] of Object.entries(DECOR)) for (let v = 0; v < (spec.variants ?? 1); v++) check(name, spec.build({ w: 2.4, d: 1.0, glass: false, variant: v }));
    check("scene", buildStationScene().group);
    expect(seen.has("BoxGeometry")).toBe(true);
  });

  it("tints station planting only slightly with the season", () => {
    let soft = 0;
    for (const spec of Object.values(DECOR))
      spec.build({ w: 2.4, d: 1.0, glass: false, variant: 0 }).traverse((o) => {
        if (!o.userData.season) return;
        expect(o.userData.soft).toBeGreaterThan(0);
        expect(o.userData.soft).toBeLessThan(0.5);
        soft++;
      });
    expect(soft).toBeGreaterThan(50);
  });

  it("moves station planting only a third of the way the house's plants move with the season", () => {
    const shift = (soft: boolean) => {
      const build = () => {
        const g = DECOR["istasyon ornek agaci:cinar"].build({ w: 1.6, d: 1.0, glass: false, variant: 0 });
        if (!soft) g.traverse((o) => delete o.userData.soft);
        return g;
      };
      const b = buildBatches([{ id: "a", owner: "a", key: `k${soft}`, index: 0, matrix: new THREE.Matrix4(), build }]);
      const read = () => {
        const out: number[] = [];
        const c = new THREE.Color();
        b.group.traverse((o) => {
          const m = o as THREE.BatchedMesh;
          if (!m.isBatchedMesh) return;
          for (let i = 0; i < m.instanceCount; i++) {
            m.getColorAt(i, c);
            out.push(c.r, c.g, c.b);
          }
        });
        return out;
      };
      b.setSeason({ winter: 0, spring: 0, summer: 1, autumn: 0 });
      const summer = read();
      b.setSeason({ winter: 1, spring: 0, summer: 0, autumn: 0 });
      return read().reduce((a, v, k) => a + Math.abs(v - summer[k]), 0);
    };
    const house = shift(false);
    const station = shift(true);
    expect(house).toBeGreaterThan(0);
    expect(station / house).toBeGreaterThan(0.2);
    expect(station / house).toBeLessThan(0.5);
  });

  it("adds no draw call to the house's batches: every station piece uses a material the house already draws", async () => {
    await loadLateItems();
    const keys = (list: ReturnType<typeof placements>) => {
      const out = new Set<string>();
      const seen = new Set<string>();
      for (const p of list) {
        if (seen.has(p.key)) continue;
        seen.add(p.key);
        buildModel(p).traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mat = m.material as THREE.Material;
          out.add(materialClass(mat)?.name ?? mat.uuid);
        });
      }
      return out;
    };
    const house = keys(placements());
    expect([...keys(stationPlacements())].filter((k) => !house.has(k))).toEqual([]);
  });

  it("draws the station's floor, hull and glass in two meshes for each of its two arms, and only its light strips glow", () => {
    const g = buildStationScene().group;
    let lit = 0;
    let all = 0;
    let meshes = 0;
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
      meshes++;
      expect(m.castShadow, m.name).toBe(false);
      const glow = m.geometry.getAttribute("glow");
      if (!glow) return;
      for (let i = 0; i < glow.count; i++) {
        all++;
        if (glow.getX(i) > 0) lit++;
      }
    });
    expect(meshes).toBe(4);
    expect(all).toBeGreaterThan(0);
    expect(lit / all).toBeLessThan(0.05);
  });

  it("lights every road lamp, feature and venue at night", () => {
    const lamps = station.obstacles.filter((o) => o.name === "istasyon lambasi" || o.name === "istasyon yakinda lambasi");
    for (const l of lamps) expect(station.lights.some((p) => inBox(p.at[0], p.at[1], l.box)), l.name).toBe(true);
    for (const v of station.venues) expect(station.lights.some((p) => inBox(p.at[0], p.at[1], v.box)), v.id).toBe(true);
  });

  it("places every station piece once, facing its road, with ids that never clash with the house", () => {
    const placed = stationPlacements();
    expect(placed.length).toBe(station.obstacles.length + station.items.length);
    const ids = new Set([...house.items.map((i) => i.id), ...house.obstacles.map((o, k) => `${o.name}#${k}`)]);
    for (const p of placed) {
      expect(ids.has(p.id), p.id).toBe(false);
      ids.add(p.id);
    }
  });
});
