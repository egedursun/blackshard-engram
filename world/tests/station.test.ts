import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildStation } from "../scripts/station.mjs";
import { decorSpec, itemSpec, stationObstacles } from "../src/items/catalog";
import { findPath } from "../src/anim/planner";
import { house, type Box } from "../src/house";
import { snapToFree, stationGrid } from "../src/nav";
import { station } from "../src/station/layout";
import { buildStation as buildStationScene } from "../src/station/scene";
import { STATION, STATION_LIMITS } from "../src/station/rules";
import { buildService } from "../src/station/service";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const json = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));
const plan = json("layout/plan.json");
const PENDING = new Set(["kamp", "plaj", "galeri"]);
const ROUND = new Set(["CylinderGeometry", "SphereGeometry", "CircleGeometry", "RingGeometry", "TorusGeometry", "ConeGeometry", "LatheGeometry", "CapsuleGeometry", "TubeGeometry", "TorusKnotGeometry"]);
const inBox = (x: number, y: number, b: Box) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
const SERVICE_PAD = -0.1;

describe("the station plan", () => {
  it("is generated from the house, the plan and the station plan", () => {
    expect(buildStation(json("layout/ev-yerlesimi.json"), plan, json("layout/station-plan.json"))).toEqual(station);
  });

  it("makes house and station one flush square, the house deck untouched", () => {
    const [x0, y0, x1, y1] = station.hull;
    const h = station.house_block;
    expect(near(x1 - x0, y1 - y0)).toBe(true);
    expect(near(x1, h[2]) && near(y1, h[3])).toBe(true);
    expect(near(station.deck[0][3], h[1]) && near(station.deck[1][2], h[0])).toBe(true);
    expect(near(station.deck[0][0], x0) && near(station.deck[0][1], y0) && near(station.deck[1][3], y1)).toBe(true);
  });

  it("separates every venue from the house and from its neighbours by one path of 1.7 corridors", () => {
    const w = Math.round(1.7 * plan.corridor * 1000) / 1000;
    expect(station.path_w).toBe(w);
    for (const b of station.bands) expect(near(Math.min(b.box[2] - b.box[0], b.box[3] - b.box[1]), w), b.id).toBe(true);
    for (const v of station.venues) {
      const r = (v.box[2] - v.box[0]) / (v.box[3] - v.box[1]);
      expect(Math.max(r, 1 / r), v.id).toBeLessThanOrEqual(STATION_LIMITS.squareness);
    }
  });

  it("leaves no undressed floor patch larger than the limit outside the venues still to come", () => {
    const step = STATION_LIMITS.scan;
    const [x0, y0, x1, y1] = station.hull;
    const cols = Math.ceil((x1 - x0) / step);
    const rows = Math.ceil((y1 - y0) / step);
    const covers: Box[] = [...stationObstacles().map((o) => o.box), ...station.walls.map((w) => w.box), ...station.items.map((i) => i.box), ...station.details.map((d) => d.box)];
    const skip = station.venues.filter((v) => PENDING.has(v.id)).map((v) => v.box);
    const open = new Uint8Array(cols * rows);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const x = x0 + (i + 0.5) * step;
        const y = y0 + (j + 0.5) * step;
        const floor = station.deck.some((b) => inBox(x, y, b)) && !skip.some((b) => inBox(x, y, b));
        open[j * cols + i] = floor && !covers.some((b) => inBox(x, y, b)) ? 1 : 0;
      }
    const size = new Uint16Array(cols * rows);
    let best = 0;
    let at = [0, 0];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        if (!open[j * cols + i]) continue;
        const s = i && j ? 1 + Math.min(size[(j - 1) * cols + i], size[j * cols + i - 1], size[(j - 1) * cols + i - 1]) : 1;
        size[j * cols + i] = s;
        if (s > best) {
          best = s;
          at = [x0 + (i + 1) * step, y0 + (j + 1) * step];
        }
      }
    expect(best * step, `an open ${(best * step).toFixed(2)} m square ends at ${at.map((v) => v.toFixed(2))}`).toBeLessThanOrEqual(STATION_LIMITS.open);
  });

  it("lets the engram walk from the airlock to every station seat and spot", () => {
    const g = stationGrid();
    const b = station.airlock.bridge;
    const start = snapToFree(g, { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 })!;
    const step = house.grid * Math.SQRT2;
    for (const i of station.items) {
      const [x, y] = i.stand;
      const inside = Math.min(x - i.box[0], i.box[2] - x, y - i.box[1], i.box[3] - y);
      const own = inside > 0 ? -inside : Math.hypot(Math.max(i.box[0] - x, 0, x - i.box[2]), Math.max(i.box[1] - y, 0, y - i.box[3]));
      const reach = own < house.actor_radius ? house.actor_radius - own + step : step;
      const end = snapToFree(g, { x, y }, reach);
      expect(end, `${i.id} has no free cell beside its stand`).not.toBeNull();
      expect(findPath(g, start, end!), `${i.id} cannot be walked to`).not.toBeNull();
    }
  });

  it("builds every station model from boxes, with nothing round", () => {
    const specs = [...new Set(stationObstacles().map((o) => o.name))].map((n) => [n, decorSpec(n)] as const).concat([...new Set(station.items.map((i) => i.item))].map((n) => [n, itemSpec(n)] as const));
    for (const [name, spec] of specs)
      for (let variant = 0; variant < Math.max(1, spec.variants ?? 1); variant++) {
        const g = spec.build({ w: 2.4, d: 1.2, glass: false, variant });
        g.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) expect(ROUND.has(m.geometry.type), `${name}: ${m.name} is a ${m.geometry.type}`).toBe(false);
        });
      }
    const scene = readFileSync(join(root, "src/station/scene.ts"), "utf8");
    for (const kind of [...ROUND, "CatmullRomCurve3", "absarc", "Math.cos"]) expect(scene.includes(kind), kind).toBe(false);
  });
});

describe("the pavilion roofs", () => {
  it("fade to a ghost while the camera is zoomed into the venue or the engram is inside, and come back after", () => {
    const scene = buildStationScene({ reducedMotion: true });
    const low = () => {
      let min = 1;
      scene.group.traverse((o) => {
        const c = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry.attributes.color : null;
        if (c && c.itemSize === 4) for (let i = 0; i < c.count; i++) min = Math.min(min, c.getW(i));
      });
      return min;
    };
    const park = station.venues.find((v) => v.id === "park")!.box;
    scene.update(0, 1, []);
    expect(low()).toBe(1);
    scene.focus("park");
    scene.update(0, 1, []);
    expect(low()).toBeCloseTo(STATION.fade.ghost, 6);
    scene.focus(null);
    scene.update(0, 1, []);
    expect(low()).toBe(1);
    scene.update(0, 1, [{ x: (park[0] + park[2]) / 2, y: (park[1] + park[3]) / 2 }]);
    expect(low()).toBeCloseTo(STATION.fade.ghost, 6);
    scene.update(0, 1, [{ x: station.airlock.x, y: station.airlock.door[1] }]);
    expect(low()).toBe(1);
  });
});

describe("the café service robots", () => {
  it("glide on routes that cross no wall, decor or other seat", () => {
    const blocks = [...stationObstacles().map((o) => ({ id: o.name, box: o.box })), ...station.walls.map((w) => ({ id: w.kind, box: w.box })), ...station.items.map((i) => ({ id: i.id, box: i.box }))];
    const pad = SERVICE_PAD;
    for (const s of station.service)
      for (const seat of s.seats)
        for (let k = 1; k < seat.route.length; k++) {
          const [a, b] = [seat.route[k - 1], seat.route[k]];
          const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
          for (let i = 0; i <= n; i++) {
            const x = a[0] + ((b[0] - a[0]) * i) / n;
            const y = a[1] + ((b[1] - a[1]) * i) / n;
            const hit = blocks.find((o) => o.id !== seat.item && x > o.box[0] + pad && x < o.box[2] - pad && y > o.box[1] + pad && y < o.box[3] - pad);
            expect(hit?.id, `${s.id} → ${seat.item} at ${x.toFixed(2)}, ${y.toFixed(2)}`).toBeUndefined();
          }
        }
  });

  it("brings the order to a seated guest the same way every time and clears it after", () => {
    const run = () => {
      const svc = buildService();
      const seat = station.service[1].seats[1];
      const stand = station.items.find((i) => i.id === seat.item)!.pose;
      const guest = [{ x: stand[0], y: stand[1] }];
      const trace: string[] = [];
      for (let t = 0; t < 60; t += 0.1) {
        svc.update(0.1, guest);
        trace.push(svc.probe()[1].phase);
      }
      expect(svc.probe()[1]).toEqual({ id: station.service[1].id, phase: "home", placed: seat.item });
      for (let t = 0; t < 60; t += 0.1) svc.update(0.1, []);
      expect(svc.probe()[1]).toEqual({ id: station.service[1].id, phase: "home", placed: null });
      expect(svc.busy()).toBe(false);
      return trace.join(",");
    };
    const first = run();
    expect(first).toContain("place");
    expect(run()).toBe(first);
  });
});
