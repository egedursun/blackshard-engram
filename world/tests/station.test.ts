import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildStation } from "../scripts/station.mjs";
import { buildModel, decorSpec, itemSpec, pieces, placements, stationItemPlacements, stationObstacles, stationPlacements } from "../src/items/catalog";
import { buildBatches, clockColor, clockOf, type Clock, type ClockInput } from "../src/scene/instancer";
import { findPath } from "../src/anim/planner";
import { house, type Box } from "../src/house";
import { snapToFree, stationGrid } from "../src/nav";
import { station } from "../src/station/layout";
import { buildStation as buildStationScene } from "../src/station/scene";
import { STATION, STATION_LIMITS, STATION_VIEWS } from "../src/station/rules";
import { STATION_TONES } from "../src/station/theme";
import { buildService } from "../src/station/service";
import { nonSolid } from "../src/scene/occlusion";
import { builtAll } from "./models";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const json = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));
const plan = json("layout/plan.json");
const PENDING = new Set<string>([]);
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
      if (!i.alt) continue;
      const side = snapToFree(g, { x: i.alt.stand[0], y: i.alt.stand[1] }, step);
      expect(side, `${i.id} has no free cell beside its side stand`).not.toBeNull();
      expect(findPath(g, start, side!), `${i.id} side stand cannot be walked to`).not.toBeNull();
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

describe("pavilion planting", () => {
  it("keeps every crown and model inside its pavilion: clear of the tall glazing, the posts and the roof beams, and of the low rail below it", () => {
    const Pv = STATION.pavilion;
    const ids = new Set([...stationPlacements(), ...stationItemPlacements()].map((p) => p.id));
    const hits: string[] = [];
    const part = new THREE.Box3();
    for (const v of station.venues.filter((x) => x.kind === "pavilion")) {
      const glass: Box = [v.box[0] + Pv.inset, v.box[1] + Pv.inset, v.box[2] - Pv.inset, v.box[3] - Pv.inset];
      const [x0, z0] = [glass[0] + Pv.post / 2, glass[1] + Pv.post / 2];
      const [x1, z1] = [glass[2] - 0.01, glass[3] - 0.01];
      for (const b of builtAll()) {
        if (!ids.has(b.p.id)) continue;
        const c = new THREE.Box3().setFromObject(b.root).getCenter(new THREE.Vector3());
        if (!inBox(c.x, c.z, glass)) continue;
        for (const root of [b.root, ...b.extras])
          root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || nonSolid(m.name)) return;
            part.setFromObject(m);
            const tall = part.max.y > Pv.sill && (part.min.x < x0 || part.min.z < z0);
            const low = part.min.y < Pv.rail && (part.max.x > x1 || part.max.z > z1);
            const roof = part.max.y > Pv.height - Pv.beam;
            if (tall || low || roof) hits.push(`${b.p.id}/${m.name}`);
          });
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("seats and spots with a view", () => {
  it("turn the engram toward the view it is there for: sunset, pond or lagoon", () => {
    const obstacles = stationObstacles();
    const placed = new Map(placements().map((p) => [p.id, p]));
    const cone = Math.cos((STATION_LIMITS.viewCone * Math.PI) / 180);
    const kinds = { ...STATION_VIEWS.seats, ...STATION_VIEWS.spots };
    for (const kind of Object.keys(kinds)) expect(station.items.some((i) => i.item === kind), kind).toBe(true);
    for (const i of station.items) {
      const views = kinds[i.item];
      if (!views) continue;
      const cx = (i.box[0] + i.box[2]) / 2;
      const cy = (i.box[1] + i.box[3]) / 2;
      const yaw = placed.get(i.id)!.yaw;
      const seat = i.item in STATION_VIEWS.seats;
      const f = seat ? [Math.sin(yaw), Math.cos(yaw)] : [i.look[0] - i.stand[0], i.look[1] - i.stand[1]];
      const fl = Math.hypot(f[0], f[1]);
      let best: number[] | null = null;
      for (const o of obstacles) {
        if (!views.includes(o.name)) continue;
        const p = [Math.min(Math.max(cx, o.box[0]), o.box[2]) - cx, Math.min(Math.max(cy, o.box[1]), o.box[3]) - cy];
        if (!best || Math.hypot(p[0], p[1]) < Math.hypot(best[0], best[1])) best = p;
      }
      expect(best, `${i.id} has no ${views.join("/")} in the station`).not.toBeNull();
      const dot = (f[0] * best![0] + f[1] * best![1]) / (fl * Math.hypot(best![0], best![1]));
      expect(dot, `${i.id} turns ${(Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI).toFixed(0)}° away from its ${views.join("/")}`).toBeGreaterThanOrEqual(cone);
    }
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

describe("the beach horizon wall", () => {
  const PHASES: Record<string, ClockInput> = { day: { daylight: 1, dusk: 0 }, dusk: { daylight: 0.5, dusk: 1 }, night: { daylight: 0, dusk: 0 } };
  const panel = placements().find((p) => p.kind === "yapay ufuk")!;

  it("paints a day sky and sea by day, a sunset at dusk and stars and a moon at night", () => {
    const root = buildModel(panel);
    root.updateMatrixWorld(true);
    const parts: { name: string; y0: number; y1: number; clock: Clock | null }[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.name.startsWith("glow.panel")) return;
      const b = new THREE.Box3().setFromObject(m);
      parts.push({ name: m.name, y0: b.min.y, y1: b.max.y, clock: clockOf(m) });
    });
    expect(parts.filter((p) => !p.clock).map((p) => p.name)).toEqual([]);
    const bands = parts.filter((p) => p.name === "glow.panel.band");
    const under = (p: (typeof parts)[number]) => bands.find((b) => p.y0 >= b.y0 - 1e-6 && p.y1 <= b.y1 + 1e-6);
    const hex = (c: Clock, i: ClockInput) => clockColor(c, i, new THREE.Color()).getHexString();
    const shows = (name: string, phase: string) => {
      const list = parts.filter((p) => p.name === name);
      expect(list.length, name).toBeGreaterThan(0);
      for (const p of list) expect(under(p), `${name} straddles a band`).toBeDefined();
      return list.some((p) => hex(p.clock!, PHASES[phase]) !== hex(under(p)!.clock!, PHASES[phase]));
    };
    const seen = (name: string) => Object.keys(PHASES).filter((ph) => shows(name, ph));
    expect(seen("glow.panel.noon")).toEqual(["day"]);
    expect(seen("glow.panel.sun")).toEqual(["dusk"]);
    expect(seen("glow.panel.moon")).toEqual(["night"]);
    expect(seen("glow.panel.star")).toEqual(["night"]);
    expect(seen("glow.panel.shade")).toEqual([]);
    expect(seen("glow.panel.cloud")).toEqual(["day", "dusk", "night"]);
  });

  it("follows the World clock in its instance colours, with no extra batch, and goes dark at night", () => {
    const root = buildModel(panel);
    const clocks: Clock[] = [];
    const bands: { h: number; clock: Clock }[] = [];
    root.traverse((o) => {
      const c = clockOf(o);
      if (!c) return;
      clocks.push(c);
      if (o.name === "glow.panel.band") bands.push({ h: new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()).y, clock: c });
    });
    const batches = buildBatches(pieces([panel]));
    const glow = batches.group.children.filter((c) => c.name.endsWith("|1.4")) as THREE.BatchedMesh[];
    expect(glow).toHaveLength(1);
    expect(batches.clocked()).toBe(new Set(clocks.map((c) => `${c.day}${c.dusk}${c.night}`)).size);
    const c = new THREE.Color();
    for (const phase of Object.keys(PHASES)) {
      batches.setClock(PHASES[phase]);
      const got = new Set<string>();
      for (let i = 0; i < glow[0].instanceCount; i++) got.add(glow[0].getColorAt(i, c).getHexString());
      expect(got, phase).toEqual(new Set(clocks.map((k) => clockColor(k, PHASES[phase], c).getHexString())));
    }
    const light = (phase: string) => bands.reduce((a, b) => a + b.h * clockColor(b.clock, PHASES[phase], c).getHSL({ h: 0, s: 0, l: 0 }).l, 0);
    expect(light("night")).toBeLessThan(light("day") * STATION_LIMITS.nightSky);
  });
});

describe("the station water", () => {
  it("darkens with the World clock at night, its glow included, in the same batch", () => {
    const night = { daylight: 0, dusk: 0 };
    const waterColor = new THREE.Color(STATION_TONES.kafe.water).getHex();
    const kinds = new Set<string>();
    const ids = new Set([...stationPlacements(), ...stationItemPlacements()].map((p) => p.id));
    for (const p of placements().filter((q) => ids.has(q.id))) {
      buildModel(p).traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || (m.material as THREE.MeshStandardMaterial).color?.getHex() !== waterColor || !(m.material as THREE.Material).transparent) return;
        kinds.add(p.kind);
        expect(clockOf(m), `${p.kind}/${m.name}`).toEqual(STATION_TONES.tide);
      });
    }
    expect([...kinds].sort()).toEqual(["anit heykel", "kamp golu", "kare havuz", "kulvar havuzu", "kumdan kale", "lagun", "park goleti", "yansima havuzu"]);
    const lagoon = placements().find((p) => p.kind === "lagun")!;
    const batches = buildBatches(pieces([lagoon]));
    const water = batches.group.children.find((c) => ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).color?.getHex() === waterColor) as THREE.BatchedMesh;
    expect(water.material).not.toBe((buildModel(lagoon).getObjectByName("fx.lagoon.water") as THREE.Mesh).material);
    batches.setClock(night);
    const c = new THREE.Color();
    for (let i = 0; i < water.instanceCount; i++) expect(water.getColorAt(i, c).getHexString()).toBe(new THREE.Color(STATION_TONES.tide.night).getHexString());
    expect(new THREE.Color(STATION_TONES.tide.night).getHSL({ h: 0, s: 0, l: 0 }).l).toBeLessThan(STATION_LIMITS.nightSky);
  });
});

describe("the galeri sculpture garden", () => {
  it("shows every sculpture in a design of its own", () => {
    const sculptures = STATION_VIEWS.spots["sergi noktasi"].filter((k) => k !== "anit heykel");
    const placed = stationPlacements().filter((p) => sculptures.includes(p.kind));
    const designs = new Set(placed.map((p) => `${p.kind}|${p.variant}`));
    expect(placed.length).toBeGreaterThanOrEqual(8);
    expect(designs.size).toBe(placed.length);
  });
});

describe("the station structure", () => {
  it("draws its opaque, unfaded structure inside the item batches of the same material, not as meshes of its own", () => {
    const scene = buildStationScene({ reducedMotion: true });
    expect(scene.statics.length).toBeGreaterThan(0);
    for (const s of scene.statics) expect(s.material.name.startsWith("class:"), s.material.name).toBe(true);
    scene.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || o.parent !== scene.group) return;
      const solid = (m.material as THREE.Material).name.startsWith("class:") && !(m.material as THREE.Material).transparent && m.geometry.attributes.color?.itemSize === 3;
      expect(solid, `${m.name} ${(m.material as THREE.Material).name}`).toBe(false);
    });
    const lagoon = placements().find((p) => p.kind === "lagun")!;
    const alone = buildBatches(pieces([lagoon])).group.children.length;
    const merged = buildBatches(pieces([lagoon]), scene.statics);
    const fresh = new Set(scene.statics.map((s) => s.material.uuid)).size;
    const shared = merged.group.children.filter((c) => scene.statics.some((s) => s.material === (c as THREE.Mesh).material)).length;
    expect(shared).toBe(fresh);
    expect(merged.group.children.length).toBeLessThanOrEqual(alone + fresh);
  });
});
