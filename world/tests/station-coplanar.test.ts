import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Box } from "../src/house";
import { extrasOf, placed, placedExtra } from "../src/items/catalog";
import { buildBuilding } from "../src/scene/building";
import { buildExterior } from "../src/scene/exterior";
import { stationPlacements } from "../src/station";
import { station } from "../src/station/layout";
import { buildStationScene } from "../src/station/scene";
import { VENUE_SCENES } from "../src/station/venues";
import { COPLANAR, clashes, facesOf, type Clash, type Face } from "./coplanar";
import { useStation } from "./station-setup";

// The z-fighting gate for the station: every road, verge and venue piece as it stands, the station's merged floors,
// kerbs, hull, pavilions and airlock, the café's own scene, and the house's walls and outer deck where they meet the
// station, scanned together in tiles. No exceptions.
const TILE = 3;

function named<T extends THREE.Object3D>(o: T, prefix: string): T {
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) m.name = `${prefix}:${m.name || (m as THREE.Mesh).geometry.type}`;
  });
  return o;
}

function pieces(): THREE.Object3D[] {
  return stationPlacements().flatMap((p) => [named(placed(p), p.kind), ...extrasOf(p).map((e, k) => named(placedExtra(e, `${p.id}.extra${k}`), `${p.kind}.extra`))]);
}

function venues(): THREE.Object3D[] {
  return station.venues.flatMap((v) => (VENUE_SCENES[v.id] ? [named(VENUE_SCENES[v.id](v).group, `venue ${v.id}`)] : []));
}

const reach = (b: Box, m: number): Box => [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
const touches = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

// Faces bucketed into square tiles of the floor plan; each tile is scanned on its own and the findings merged.
function scan(faces: Face[], area: Box[], gap = COPLANAR.gap): Clash[] {
  const tiles = new Map<string, Face[]>();
  for (const f of faces) {
    const xs = f.pts.map((p) => p.x);
    const zs = f.pts.map((p) => p.z);
    const fb: Box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    if (!area.some((b) => touches(b, fb))) continue;
    for (let i = Math.floor(fb[0] / TILE); i <= Math.floor(fb[2] / TILE); i++)
      for (let j = Math.floor(fb[1] / TILE); j <= Math.floor(fb[3] / TILE); j++) {
        const k = `${i}:${j}`;
        const l = tiles.get(k);
        if (l) l.push(f);
        else tiles.set(k, [f]);
      }
  }
  const out = new Map<string, Clash>();
  for (const [k, list] of tiles) {
    const [i, j] = k.split(":").map(Number);
    for (const c of clashes(list, gap)) {
      // Report the tile where the two faces meet: a large face's first corner can lie far from the overlap.
      c.at.set((i + 0.5) * TILE, c.at.y, (j + 0.5) * TILE);
      const key = `${c.a}|${c.b}|${k}|${Math.round(c.at.y * 100)}`;
      if (!out.has(key)) out.set(key, c);
    }
  }
  return [...out.values()];
}

function report(list: Clash[]): string[] {
  const out = list.map((c) => `${c.a} | ${c.b} at (${c.at.x.toFixed(2)}, ${c.at.y.toFixed(3)}, ${c.at.z.toFixed(2)}) ${(c.area * 1e4).toFixed(1)} cm² gap ${(c.gap * 1e3).toFixed(2)} mm`).sort();
  return out;
}

const AREA: Box[] = [...station.deck, station.airlock.bridge, station.airlock.door].map((b) => reach(b, 0.6));

describe("station z-fighting", () => {
  useStation();
  const scene = named(buildStationScene().group, "station");
  const decor = pieces();
  const venue = venues();

  it("covers every road piece, venue item and venue scene", () => {
    expect(decor.length).toBeGreaterThan(station.obstacles.length);
    expect(venue.length).toBeGreaterThan(0);
  });

  it("builds no two overlapping faces on one plane anywhere in the station, the airlock or the café", () => {
    const faces = facesOf([scene, ...decor, ...venue], { colours: true });
    expect(report(scan(faces, AREA))).toEqual([]);
  });

  it("lays nothing of the station flush on the house's walls or outer deck", () => {
    const house = [named(buildBuilding().group, "house"), named(buildExterior(false).group, "deck")];
    const faces = facesOf([scene, ...decor, ...venue, ...house], { colours: true });
    const hits = scan(faces, AREA).filter((c) => /^(house|deck):/.test(c.a) !== /^(house|deck):/.test(c.b));
    expect(report(hits)).toEqual([]);
  });

  it("stands every station piece on the floor: nothing floats above it or sinks below the deck", () => {
    const bad: string[] = [];
    for (const o of decor) {
      const b = new THREE.Box3().setFromObject(o);
      if (b.isEmpty()) continue;
      if (b.min.y > 0.02 || b.min.y < -0.02) bad.push(`${o.name} stands at ${b.min.y.toFixed(3)} m`);
    }
    expect(bad).toEqual([]);
  });

  it("fills every planter to its rim: soil just below the rim's top and touching every rim bar, with no gap", () => {
    const bad: string[] = [];
    let checked = 0;
    const gap = (a: THREE.Box3, b: THREE.Box3) => Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x, a.min.z - b.max.z, b.min.z - a.max.z);
    for (const o of decor) {
      const rims: THREE.Box3[] = [];
      const soils: THREE.Box3[] = [];
      o.updateMatrixWorld(true);
      o.traverse((m) => {
        if (!(m as THREE.Mesh).isMesh) return;
        if (/planter\.rim$/.test(m.name)) rims.push(new THREE.Box3().setFromObject(m));
        if (/planter\.soil$/.test(m.name)) soils.push(new THREE.Box3().setFromObject(m));
      });
      if (!rims.length || !soils.length) continue;
      checked++;
      const soil = soils.reduce((a, b) => a.union(b), soils[0].clone());
      const top = Math.min(...rims.map((r) => r.max.y));
      if (soil.max.y > top - 0.003) bad.push(`${o.name}: soil at ${soil.max.y.toFixed(3)} m, rim top at ${top.toFixed(3)} m`);
      for (const r of rims) if (gap(soil, r) > 0.002) bad.push(`${o.name}: ${(gap(soil, r) * 1000).toFixed(1)} mm between soil and rim`);
    }
    expect(checked).toBeGreaterThan(40);
    expect(bad).toEqual([]);
  });

  it("catches a soil top laid flush with its rim", () => {
    const g = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.BoxGeometry(1, 0.05, 1), new THREE.MeshStandardMaterial({ color: "#cccccc" }));
    const soil = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.02, 0.8), new THREE.MeshStandardMaterial({ color: "#553322" }));
    rim.name = "rim";
    soil.name = "soil";
    soil.position.y = 0.015;
    g.add(rim, soil);
    const found = report(scan(facesOf([g]), [[-1, -1, 1, 1]]));
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((l) => l.startsWith("rim | soil"))).toBe(true);
    soil.position.y = 0.01;
    expect(report(scan(facesOf([g]), [[-1, -1, 1, 1]]))).toEqual([]);
  });
});
